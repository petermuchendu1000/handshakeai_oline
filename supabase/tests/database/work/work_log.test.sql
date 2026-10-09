-- The Work log: sessions, events, notes and process evidence (15 §2.2, §3.6, §4.5, §6.2, §10.1). Test IDs:
-- work.c5_no_time_decrement_path (I8, C5), work.c9_no_content_columns (I12, C9), work.c9_event_schema_matches_policy (database part:
-- the closed lists are exactly the published ones), work.i5_single_counting_interval, work.i5_lease_gates_counting,
-- work.c1_outage_credit_applied (database part: credit only by the system, with its incident and DR, once per incident),
-- append-only, RLS (never a lab role, D-07), cross-tenant.
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_config(:'lab_b', :'btv') as bcv_b \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'prc') as brf \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'prc') as brf2 \gset
select tests.wrk_brief(tests.wrk_item(:'bcv_b'), :'prc2') as brf_b \gset
select tests.wrk_open(:'brf', '0192f2a0-0000-7000-8000-0000000000ab') as wss \gset
select tests.wrk_open(:'brf_b', '0192f2a0-0000-7000-8000-0000000000bb') as wss_b \gset

-- ---------------------------------------------------------------------------------------------------------
-- C9: no content columns; the closed lists are the published policy (M-11, E-49, GetWorkLogPolicy)
-- ---------------------------------------------------------------------------------------------------------
select columns_are('work', 'work_log_events', array['id','session_id','lab_org_id','practitioner_id','seq','client_event_id','type','cause','source',
                   'tab_id','occurred_at','client_occurred_at','client_mono_ms','received_at','seconds','refers_to_gap_from','note_sha256',
                   'incident_ref','decision_record_id','recorded_at','recorded_by'],
                   'work.c9_no_content_columns: work_log_events holds only the published event fields');
select columns_are('work', 'work_process_events', array['id','session_id','brief_id','lab_org_id','practitioner_id','type','question_key',
                   'char_count','outcome','critic_note_id','occurred_at','client_event_id','recorded_at','recorded_by'],
                   'work.c9_no_content_columns: work_process_events holds sizes and ids, never content');
select is_empty($$ select a.attname from pg_attribute a
                    where a.attrelid in ('work.work_log_events'::regclass, 'work.work_process_events'::regclass) and a.attnum > 0 and not a.attisdropped
                      and (a.atttypid in ('jsonb'::regtype, 'json'::regtype, 'bytea'::regtype)
                           or a.attname ~ '(content|text|body|key_code|keystroke|pointer|position|screenshot|clipboard|answer|value)') $$,
                'work.c9_no_content_columns: no free-form, binary or input-capture column');
select is((select pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_wle__type'),
          'CHECK ((type = ANY (ARRAY[''opened''::text, ''focus_gained''::text, ''focus_lost''::text, ''paused''::text, ''resumed''::text, ''held_idle''::text, ''time_added''::text, ''submitted''::text, ''closed''::text, ''outage_credit''::text])))',
          'work.c9_event_schema_matches_policy: event types are exactly the published ten');
select is((select pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_work_process_events__type'),
          'CHECK ((type = ANY (ARRAY[''paste''::text, ''reference_answer_opened''::text, ''critic_enabled''::text, ''critic_disabled''::text, ''critic_note_shown''::text, ''critic_note_dismissed''::text, ''code_run''::text])))',
          'work.c9_event_schema_matches_policy: process-event types are exactly the published seven');
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'keystroke', 'source', 'client',
                          'tab_id', '0192f2a0-0000-7000-8000-0000000000ab'))$f$, :'wss'),
                   '%ck_wle__type%', 'work.c9_event_schema_matches_policy: an unpublished event type is refused');
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'focus_lost', 'cause', 'mouse_moved',
                          'source', 'client', 'tab_id', '0192f2a0-0000-7000-8000-0000000000ab'))$f$, :'wss'),
                   '%ck_wle__cause%', 'work.c9_event_schema_matches_policy: an unpublished cause is refused');

-- ---------------------------------------------------------------------------------------------------------
-- C5: no event and no update removes time
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'time_added', 'seconds', -60,
                          'refers_to_gap_from', now(), 'source', 'client', 'tab_id', '0192f2a0-0000-7000-8000-0000000000ab'))$f$, :'wss'),
                   '%ck_wle__seconds%', 'work.c5_no_time_decrement_path: no negative event exists');
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'focus_lost', 'seconds', 60,
                          'source', 'client', 'tab_id', '0192f2a0-0000-7000-8000-0000000000ab'))$f$, :'wss'),
                   '%ck_wle__seconds%', 'work.c5_no_time_decrement_path: seconds only on additive events');
update work.work_sessions set logged_seconds = 1200, added_seconds = 300, held_seconds = 60 where id = :'wss';
select throws_like(format('update work.work_sessions set logged_seconds = 1000 where id = %L', :'wss'), 'WORK.TIME_DECREMENT_FORBIDDEN%',
                   'work.c5_no_time_decrement_path: counted seconds never fall');
select throws_like(format('update work.work_sessions set added_seconds = 0 where id = %L', :'wss'), 'WORK.TIME_DECREMENT_FORBIDDEN%',
                   'work.c5_no_time_decrement_path: added seconds never fall');
select throws_like(format('update work.work_sessions set held_seconds = 0 where id = %L', :'wss'), 'WORK.TIME_DECREMENT_FORBIDDEN%',
                   'work.c5_no_time_decrement_path: held seconds never fall');
select tests.act_as_writer('work');
select throws_ok(format('delete from work.work_sessions where id = %L', :'wss'), '42501', null,
                 'work.c5_no_time_decrement_path: no role deletes a session');
select tests.reset_actor();
select is_empty($$ select r.rolname from pg_roles r where (r.rolname like 'writer\_%' or r.rolname in ('authenticated','app_system','app_retention'))
                    and has_table_privilege(r.rolname, 'work.work_sessions', 'DELETE') $$,
                'work.c5_no_time_decrement_path: nobody holds delete on work sessions');

-- ---------------------------------------------------------------------------------------------------------
-- I5: lease gate and one counting interval per practitioner
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'focus_gained', 'source', 'client',
                          'tab_id', '0192f2a0-0000-7000-8000-0000000000cc'))$f$, :'wss'),
                   'WORK.LEASE_LOST%', 'work.i5_lease_gates_counting: only the lease-holding tab starts counting');
select lives_ok(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'focus_gained', 'source', 'client',
                          'tab_id', '0192f2a0-0000-7000-8000-0000000000ab', 'client_event_id', '0192f2a0-0000-7000-8000-0000000e0001'))$f$, :'wss'),
                'work.i5_lease_gates_counting: the lease holder counts');
select is(work.append_work_log_event(jsonb_build_object('session_id', :'wss', 'type', 'focus_gained', 'source', 'client',
            'tab_id', '0192f2a0-0000-7000-8000-0000000000ab', 'client_event_id', '0192f2a0-0000-7000-8000-0000000e0001')),
          (select id from work.work_log_events where client_event_id = '0192f2a0-0000-7000-8000-0000000e0001'),
          'work.append_work_log_event: a replayed client event is applied once');
select is((select array_agg(seq order by seq)::text from work.work_log_events where session_id = :'wss'), '{1,2}',
          'work.append_work_log_event: events are sequenced per session by the database');
update work.work_sessions set counting_since = now() where id = :'wss';
update work.briefs set status = 'returned', returned_at = now(), return_cause = 'restriction' where id = :'brf2';
update work.briefs set status = 'reserved', reserved_until = now() + interval '1 hour' where id = :'brf2';
select tests.wrk_open(:'brf2', '0192f2a0-0000-7000-8000-0000000000ad') as wss2 \gset
select throws_like(format('update work.work_sessions set counting_since = now() where id = %L', :'wss2'), '%uq_work_sessions__one_counting%',
                   'work.i5_single_counting_interval: a second counting interval for the same practitioner is refused');

-- ---------------------------------------------------------------------------------------------------------
-- Closed sessions, outage credit (D-35), notes
-- ---------------------------------------------------------------------------------------------------------
update work.work_sessions set counting_since = null where id = :'wss';
select tests.wrk_submit(:'brf', :'wss') as sub \gset
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'resumed', 'source', 'client',
                          'tab_id', '0192f2a0-0000-7000-8000-0000000000ab'))$f$, :'wss'),
                   'WORK.SESSION_CLOSED%', 'work.c1_every_terminal_path_closes_session: a closed session takes no more counting events');
select throws_like(format($f$update work.work_sessions set status = 'open', meter_state = 'running', closed_at = null, close_reason = null where id = %L$f$, :'wss'),
                   'WORK.SESSION_CLOSED%', 'work.c5_no_time_decrement_path: a closed session never reopens');
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'outage_credit', 'seconds', 600,
                          'source', 'client', 'incident_ref', 'INC-7K2QMA', 'decision_record_id', gen_random_uuid()))$f$, :'wss'),
                   '%ck_wle__outage_credit%', 'work.c1_outage_credit_applied: outage credit is a system event with its incident and DR');
select lives_ok(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'outage_credit', 'seconds', 600,
                          'source', 'system', 'incident_ref', 'INC-7K2QMA', 'decision_record_id', gen_random_uuid()))$f$, :'wss'),
                'work.c1_outage_credit_applied: credit lands on a closed session (work.work_session.credited)');
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'outage_credit', 'seconds', 300,
                          'source', 'system', 'incident_ref', 'INC-7K2QMA', 'decision_record_id', gen_random_uuid()))$f$, :'wss'),
                   '%uq_wle__session_incident%', 'work.c1_outage_credit_applied: once per session and incident');
select lives_ok(format('update work.work_sessions set outage_credit_seconds = 600 where id = %L', :'wss'),
                'work.c1_outage_credit_applied: the closed session''s credited total rises');
select throws_like(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'time_added', 'seconds', 120,
                          'refers_to_gap_from', now(), 'source', 'client', 'tab_id', '0192f2a0-0000-7000-8000-0000000000ad', 'note_sha256', repeat('a', 64)))$f$, :'wss2'),
                   'WORK.NOTE_MISSING%', 'work.work_log_notes: the note is stored before the event that cites it');
insert into work.work_log_notes (note_sha256, salt, practitioner_id, note)
values (encode(sha256('\x0f0e0d0c0b0a09080706050403020100'::bytea || convert_to('reading a source', 'UTF8')), 'hex'),
        '\x0f0e0d0c0b0a09080706050403020100', :'prc', 'reading a source');
select lives_ok(format($f$select work.append_work_log_event(jsonb_build_object('session_id', %L, 'type', 'time_added', 'seconds', 120,
                          'refers_to_gap_from', now(), 'source', 'client', 'tab_id', '0192f2a0-0000-7000-8000-0000000000ad',
                          'note_sha256', (select note_sha256 from work.work_log_notes limit 1)))$f$, :'wss2'),
                'work.i18_time_added_bounded_by_gap: Add time with its note is recorded (gap bound applied by the domain)');
select throws_like($$ insert into work.work_log_notes (note_sha256, salt, practitioner_id, note)
                      values (repeat('a', 64), '\x0f0e0d0c0b0a09080706050403020100', gen_random_uuid(), 'x') $$,
                   '%ck_work_log_notes__hash%', 'work.work_log_notes: the hash is the salted hash of the note');

-- Process evidence (C16)
insert into work.work_process_events (session_id, brief_id, lab_org_id, practitioner_id, type, char_count, occurred_at)
values (:'wss2', :'brf2', :'lab_a', :'prc', 'paste', 1200, now());
select throws_like(format($f$insert into work.work_process_events (session_id, brief_id, lab_org_id, practitioner_id, type, occurred_at)
                      values (%L, %L, %L, %L, 'paste', now())$f$, :'wss2', :'brf2', :'lab_a', :'prc'),
                   '%ck_work_process_events__paste%', 'work.c9_no_content_columns: a paste is recorded by its size only');

-- Append-only
select tests.assert_append_only('work.work_log_events');
select tests.assert_append_only('work.work_process_events');
select tests.assert_append_only('work.work_log_notes');

-- RLS: own, staff with work_log:read in scope, never lab
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from work.work_sessions), 2, 'work.rls.work_sessions_owner_reads_own');
select ok((select count(*)::int from work.work_log_events) >= 4, 'work.rls.work_log_events_owner_reads_own');
select is((select count(*)::int from work.work_log_notes), 1, 'work.rls.work_log_notes_owner_reads_own');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from work.work_sessions), 2, 'work.rls.work_sessions_staff_with_work_log_read_in_scope');
select is((select count(*)::int from work.work_log_notes), 0, 'work.rls.work_log_notes_staff_denied');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from work.work_sessions), 0, 'work.rls.work_sessions_staff_without_work_log_read_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from work.work_sessions) + (select count(*)::int from work.work_log_events), 0,
          'work.c20_lab_views_no_time: no lab role reads per-person time (D-07)');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('work.work_sessions', :'lab_a', :'lab_b');

select * from finish();
rollback;
