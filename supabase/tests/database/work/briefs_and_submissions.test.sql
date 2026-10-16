-- Briefs, drafts, submissions and payloads (15 §2.2, §3.3, §4.2, §4.6, §6.2, §10.1). Test IDs: work.c3_brief_pin_immutable (I2, C3),
-- work.c5_accepted_terminal (I10, C5), work.i1_item_once_per_practitioner, work.c1_every_terminal_path_closes_session (database part,
-- I9, C1), work.i4_submission_append_only, work.i4_payload_hash_matches, work.i16_no_silent_overwrite (database part),
-- work.c15_payload_erasable, work.c16_attestation_enforced (database part), app.has_active_brief_on, RLS, cross-tenant.
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['support_agent']) as sup \gset
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_config(:'lab_b', :'btv') as bcv_b \gset
select tests.wrk_item(:'bcv', 2::smallint) as itm \gset
select tests.wrk_item(:'bcv_b') as itm_b \gset
select tests.wrk_brief(:'itm', :'prc') as brf \gset
select tests.wrk_brief(:'itm_b', :'prc2') as brf_b \gset

-- ---------------------------------------------------------------------------------------------------------
-- I1 and C3 pins
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format('select tests.wrk_brief(%L, %L)', :'itm', :'prc'), '%uq_briefs__item_practitioner%',
                   'work.i1_item_once_per_practitioner: an item is issued to a practitioner once, ever');
select throws_like(format('update work.briefs set standard_version_id = gen_random_uuid() where id = %L', :'brf'), 'WORK.PIN_IMMUTABLE%',
                   'work.c3_brief_pin_immutable: the Standard version is pinned at reservation');
select throws_like(format('update work.briefs set brief_config_version_id = %L where id = %L', :'bcv_b', :'brf'), 'WORK.PIN_IMMUTABLE%',
                   'work.c3_brief_pin_immutable: the configuration version is pinned');
select throws_like(format('update work.briefs set rate_minor = 1 where id = %L', :'brf'), 'WORK.PIN_IMMUTABLE%',
                   'work.c3_brief_pin_immutable: the rate snapshot is pinned (X1 support)');
select throws_like(format('update work.briefs set estimate_max_seconds = 9999 where id = %L', :'brf'), 'WORK.PIN_IMMUTABLE%',
                   'work.c3_brief_pin_immutable: the estimate is pinned');
select throws_like(format('update work.briefs set practitioner_id = %L where id = %L', :'prc2', :'brf'), 'WORK.PIN_IMMUTABLE%',
                   'work.c3_brief_pin_immutable: the brief never changes hands');
-- The disallowed purpose is DERIVED from this brief type's own `allowed_purposes` rather than written in.
-- It used to be the literal `'ceiling'`, and that expired: `20261016160000_work_brief_types_allow_ceiling_purpose`
-- added `ceiling` to every type holding production work (16 §4.9.1 step 1), so the insert stopped throwing — and
-- because `throws_like` then let the row land, the three later count assertions in this file saw two briefs where
-- they wanted one. One migration, four failures, only one of them its own. Asserting the TRIGGER rather than a
-- particular purpose cannot expire that way: the value is whatever `ck_brief_types__purposes` admits and this
-- type does not.
select p as bad_purpose
  from unnest(array['production', 'qualification', 'calibration', 'ceiling', 'realism', 'gold_check']) as p
 where p <> all (select unnest(t.allowed_purposes)
                   from work.briefs b
                   join work.brief_type_versions v on v.id = b.brief_type_version_id
                   join work.brief_types t on t.id = v.brief_type_id
                  where b.id = :'brf')
 order by p
 limit 1 \gset
-- Both arguments cast: `isnt` is polymorphic, and two untyped literals give
-- "could not determine polymorphic type because input has type unknown", which kills the file rather than
-- failing one assertion (pg_prove then reports "planned 58 but ran 6").
select isnt(:'bad_purpose'::text, ''::text, 'work.briefs: this brief type disallows at least one purpose, so the guard below is testable');
select throws_like(format($f$insert into work.briefs (ref, lab_org_id, item_id, practitioner_id, purpose, engagement_id, placement_id, calibration_round_id,
                        brief_type_version_id, brief_config_version_id, standard_version_id, estimate_min_seconds, estimate_max_seconds, rate_minor,
                        rate_unit, currency, reserved_at, reserved_until, last_activity_at)
                      select app.new_ref('BR'), lab_org_id, item_id, %L, %L, engagement_id, placement_id, null, brief_type_version_id,
                             brief_config_version_id, standard_version_id, 600, 1200, 1, 'hour', 'USD', now(), now(), now()
                        from work.briefs where id = %L$f$, :'prc2', :'bad_purpose', :'brf'),
                   'WORK.PURPOSE_NOT_ALLOWED%', 'work.briefs: the purpose is one the brief type allows (35 R-010)');
-- A returned brief drawn again re-pins (new work, §3.3).
update work.briefs set status = 'returned', returned_at = now(), return_cause = 'reservation_expired' where id = :'brf';
select lives_ok(format($f$update work.briefs set status = 'reserved', standard_version_id = gen_random_uuid(), reserved_until = now() + interval '2 hours'
                          where id = %L$f$, :'brf'),
                'work.c3_brief_pin_immutable: a returned brief drawn again pins the then-live Standard');

-- ---------------------------------------------------------------------------------------------------------
-- C1: an open brief session exists only while the brief is in_progress (checked at commit)
-- ---------------------------------------------------------------------------------------------------------
select tests.wrk_open(:'brf') as wss \gset
select throws_like(format($f$update work.briefs set status = 'skipped' where id = %L; set constraints work.briefs__closes_session immediate$f$, :'brf'),
                   'WORK.SESSION_NOT_CLOSED%', 'work.c1_every_terminal_path_closes_session: skipping without closing the session fails');
select throws_like(format($f$update work.briefs set status = 'returned', returned_at = now(), return_cause = 'restriction' where id = %L;
                          set constraints work.briefs__closes_session immediate$f$, :'brf'),
                   'WORK.SESSION_NOT_CLOSED%', 'work.c1_every_terminal_path_closes_session: returning without closing the session fails');
select throws_like(format($f$update work.briefs set status = 'voided', voided_at = now(), void_cause = 'item_withdrawn' where id = %L;
                          set constraints work.briefs__closes_session immediate$f$, :'brf'),
                   'WORK.SESSION_NOT_CLOSED%', 'work.c1_every_terminal_path_closes_session: voiding without closing the session fails');
select throws_like(format($f$update work.briefs set status = 'set_aside' where id = %L; set constraints work.briefs__closes_session immediate$f$, :'brf'),
                   'WORK.SESSION_NOT_CLOSED%', 'work.c1_every_terminal_path_closes_session: setting aside without closing the session fails');

-- ---------------------------------------------------------------------------------------------------------
-- Drafts (I16)
-- ---------------------------------------------------------------------------------------------------------
insert into work.brief_drafts (id, brief_id, lab_org_id, practitioner_id, lease_tab_id, lease_claimed_at, lease_seen_at)
values ('0192f2a0-0000-7000-8000-0000000d0001', :'brf', :'lab_a', :'prc', '0192f2a0-0000-7000-8000-0000000000ab', now(), now());
insert into work.brief_draft_answers (brief_draft_id, brief_id, question_key, value, value_schema_version, rev)
values ('0192f2a0-0000-7000-8000-0000000d0001', :'brf', 'choice', '{"choice":"A"}', 1, 1);
select throws_like(format($f$update work.brief_draft_answers set value = '{"choice":"B"}' where brief_id = %L$f$, :'brf'), 'WORK.DRAFT_CONFLICT%',
                   'work.i16_no_silent_overwrite: an answer changes only with its revision counter');
select lives_ok(format($f$update work.brief_draft_answers set value = '{"choice":"B"}', rev = rev + 1 where brief_id = %L and rev = 1$f$, :'brf'),
                'work.i16_no_silent_overwrite: compare-and-set on the revision');
select throws_like(format($f$update work.brief_drafts set ui_state = '{"scroll":120}' where id = '0192f2a0-0000-7000-8000-0000000d0001'$f$),
                   '%ck_brief_drafts__ui_state%', 'work.brief_drafts: scroll position stays on the device');

-- ---------------------------------------------------------------------------------------------------------
-- Submissions and payloads (I4)
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($f$select work.insert_submission(jsonb_build_object('brief_id', %L, 'idempotency_key', gen_random_uuid(),
                          'answers', '{"choice":{"choice":"A"}}'::jsonb, 'answers_sha256', repeat('0', 64), 'work_session_id', %L))$f$, :'brf', :'wss'),
                   'WORK.PAYLOAD_HASH_MISMATCH%', 'work.i4_payload_hash_matches: the answers hash to the declared hash (RFC 8785)');
select tests.act_as_writer('work');
select throws_like(format($f$insert into work.submissions (lab_org_id, brief_id, practitioner_id, revision_no, kind, brief_type_version_id,
                        brief_config_version_id, standard_version_id, answers_sha256, answers_schema_version, idempotency_key, logged_seconds_at_submit, work_session_id)
                      select lab_org_id, id, practitioner_id, 1, 'initial', brief_type_version_id, brief_config_version_id, gen_random_uuid(), repeat('1', 64), 1,
                             gen_random_uuid(), 0, %L from work.briefs where id = %L$f$, :'wss', :'brf'),
                   'WORK.PIN_IMMUTABLE%', 'work.i4_submission_append_only: a submission carries its brief''s pinned versions');
select throws_like(format($f$insert into work.submissions (lab_org_id, brief_id, practitioner_id, revision_no, kind, brief_type_version_id,
                        brief_config_version_id, standard_version_id, answers_sha256, answers_schema_version, idempotency_key, logged_seconds_at_submit, work_session_id)
                      select lab_org_id, id, practitioner_id, 1, 'initial', brief_type_version_id, brief_config_version_id, standard_version_id, repeat('1', 64), 1,
                             gen_random_uuid(), 0, %L from work.briefs where id = %L; set constraints work.submissions__payload_present immediate$f$, :'wss', :'brf'),
                   'WORK.PAYLOAD_MISSING%', 'work.i4_payload_hash_matches: a submission commits with its answers');
select throws_like(format($f$insert into work.submissions (lab_org_id, brief_id, practitioner_id, revision_no, kind, brief_type_version_id,
                        brief_config_version_id, standard_version_id, answers_sha256, answers_schema_version, idempotency_key, logged_seconds_at_submit, work_session_id,
                        attestation_key) select lab_org_id, id, practitioner_id, 1, 'initial', brief_type_version_id, brief_config_version_id, standard_version_id,
                        repeat('1', 64), 1, gen_random_uuid(), 0, %L, 'attestation.own_work@1' from work.briefs where id = %L$f$, :'wss', :'brf'),
                   '%ck_submissions__attestation%', 'work.c16_attestation_enforced: an attestation names its text version and when it was given');
select tests.reset_actor();
select tests.wrk_submit(:'brf', :'wss') as sub \gset
select is((select status || ':' || close_reason from work.work_sessions where id = :'wss'), 'closed:submitted',
          'work.c1_every_terminal_path_closes_session: submitting closes the round''s session');
select is((select type from work.work_log_events where session_id = :'wss' order by seq desc limit 1), 'submitted',
          'work.c1_every_terminal_path_closes_session: the Work log ends with submitted');
select is((select revision_no || ':' || kind from work.submissions where id = :'sub'), '1:initial', 'work.i4_submission_append_only: revision 1 is initial');
select throws_like(format($f$select work.insert_submission(jsonb_build_object('brief_id', %L, 'idempotency_key', gen_random_uuid(),
                          'answers', '{"a":1}'::jsonb, 'answers_sha256', standing.sha256_hex(standing.jcs('{"a":1}'::jsonb)), 'work_session_id', %L))$f$, :'brf', :'wss'),
                   'WORK.BRIEF_NOT_OPEN%', 'work.i4_submission_append_only: a submitted brief takes no further submission until rework');
select is(work.insert_submission(jsonb_build_object('brief_id', :'brf', 'idempotency_key',
             (select idempotency_key from work.submissions where id = :'sub'))), :'sub'::uuid,
          'work.i4_submission_append_only: a replayed Submit returns the same submission (idempotency key)');
select throws_like(format('update work.briefs set current_submission_id = gen_random_uuid() where id = %L', :'brf'), '%',
                   'work.i4_submission_append_only: the current submission is a real, latest revision');

-- ---------------------------------------------------------------------------------------------------------
-- C5: accepted is terminal; only quality's events lead there
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format('update work.briefs set status = ''in_progress'' where id = %L', :'brf'), 'WORK.INVALID_TRANSITION%',
                   'work.c5_accepted_terminal: a submitted brief is not reopened without a rework request');
update work.briefs set status = 'in_review' where id = :'brf';
update work.briefs set status = 'rework_requested' where id = :'brf';
select tests.wrk_open(:'brf') as wss2 \gset
select is((select seq from work.work_sessions where id = :'wss2'), 2::smallint, 'work.c1_every_terminal_path_closes_session: rework opens session 2 (paid)');
select tests.wrk_submit(:'brf', :'wss2', '{"choice":{"choice":"B"}}') as sub2 \gset
select is((select revision_no || ':' || kind || ':' || (supersedes_submission_id = :'sub')::text from work.submissions where id = :'sub2'), '2:rework:true',
          'work.i4_submission_append_only: rework is revision 2 superseding revision 1');
update work.briefs set status = 'accepted', accepted_at = now() where id = :'brf';
select throws_like(format('update work.briefs set status = ''not_accepted'' where id = %L', :'brf'), 'WORK.INVALID_TRANSITION%',
                   'work.c5_accepted_terminal: accepted never becomes not accepted');
select throws_like(format('update work.briefs set status = ''voided'', voided_at = now(), void_cause = ''ops_decision'' where id = %L', :'brf'),
                   'WORK.INVALID_TRANSITION%', 'work.c5_accepted_terminal: accepted is never voided');
select throws_like(format('update work.briefs set status = ''rework_requested'' where id = %L', :'brf'), 'WORK.INVALID_TRANSITION%',
                   'work.c5_accepted_terminal: accepted never returns to rework');
select throws_like(format('update work.briefs set status = ''accepted'', accepted_at = now() where id = %L', :'brf_b'), 'WORK.INVALID_TRANSITION%',
                   'work.c5_accepted_terminal: a reserved brief cannot be accepted (Work never judges)');
select tests.assert_append_only('work.submissions');
select tests.assert_append_only('work.submission_payloads');
select tests.act_as_retention();
select lives_ok(format('delete from work.submission_payloads where submission_id = %L', :'sub'),
                'work.c15_payload_erasable: answers are deleted at retention by app_retention');
select tests.reset_actor();
select is((select count(*)::int from work.submissions where brief_id = :'brf'), 2, 'work.c15_payload_erasable: the submission rows stay (provenance)');

-- ---------------------------------------------------------------------------------------------------------
-- app.has_active_brief_on and RLS
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc2');
select ok(app.has_active_brief_on(:'itm_b'), 'app.has_active_brief_on: a reserved brief gives access to its item');
select is((select count(*)::int from work.items), 1, 'work.rls.items_assigned_practitioner_reads_item');
select ok(not app.has_active_brief_on(:'itm'), 'app.has_active_brief_on: not on another practitioner''s item');
select tests.act_as_practitioner(:'prc');
select ok(not app.has_active_brief_on(:'itm'), 'app.has_active_brief_on: an accepted brief no longer opens the item');
select is((select count(*)::int from work.briefs), 1, 'work.rls.briefs_owner_reads_own');
select is((select count(*)::int from work.submissions), 2, 'work.rls.submissions_owner_reads_own');
select is((select count(*)::int from work.submission_payloads), 1, 'work.rls.submission_payloads_owner_reads_own');
select is((select count(*)::int from work.brief_drafts), 1, 'work.rls.brief_drafts_owner_reads_own');
select is((select count(*)::int from work.brief_config_versions), 1, 'work.rls.brief_config_versions_practitioner_reads_pinned');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from work.briefs), 1, 'work.rls.briefs_staff_scoped_reads_client_only');
select is((select count(*)::int from work.brief_drafts), 0, 'work.rls.brief_drafts_staff_denied (working notes)');
select tests.act_as_staff(:'sup');
select is((select count(*)::int from work.submissions), 0, 'work.rls.submissions_staff_without_content_read_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from work.briefs) + (select count(*)::int from work.submissions), 0,
          'work.c20_lab_views_no_time: labs read no brief or submission row directly (only work.lab_submission_v)');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('work.briefs', :'lab_a', :'lab_b');

select * from finish();
rollback;
