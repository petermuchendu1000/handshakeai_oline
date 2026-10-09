-- Time corrections, skips, problem reports, training progress and the two projections (15 §2.2, §3.7–§3.9, §4.8–§4.9, §6.2).
-- Test IDs: work.c5_no_time_decrement_path (a downward correction is only the practitioner's own, auto-accepted),
-- RLS per table, append-only skips, cross-tenant.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['welfare_lead']) as wel \gset
select tests.make_staff(array['comms_editor']) as ce \gset
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_config(:'lab_b', :'btv') as bcv_b \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'prc') as brf \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'prc') as brf2 \gset
select tests.wrk_brief(tests.wrk_item(:'bcv_b'), :'prc2') as brf_b \gset
select tests.wrk_open(:'brf') as wss \gset
select tests.wrk_submit(:'brf', :'wss') as sub \gset
select tests.wrk_open(:'brf_b', '0192f2a0-0000-7000-8000-0000000000bb') as wss_b \gset
select tests.wrk_submit(:'brf_b', :'wss_b') as sub_b \gset

-- ---------------------------------------------------------------------------------------------------------
-- Time corrections (C5)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.correction(p_sub uuid, p_logged int, p_requested int, p_status text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into work.time_corrections (lab_org_id, session_id, submission_id, brief_id, practitioner_id, logged_seconds, requested_seconds,
                                     delta_seconds, reason, threshold_bps, status, review_due_at)
  select s.lab_org_id, s.work_session_id, s.id, s.brief_id, s.practitioner_id, p_logged, p_requested, p_requested - p_logged,
         'I worked offline on the source for this brief', 5000, p_status, case when p_status = 'pending' then now() + interval '2 days' end
    from work.submissions s where s.id = p_sub
  returning id into v;
  return v;
end $$;
select throws_like(format('select pg_temp.correction(%L, 1200, 900, ''pending'')', :'sub'), '%ck_time_corrections__downward_own%',
                   'work.c5_no_time_decrement_path: a downward correction never waits for staff');
select throws_like(format('select pg_temp.correction(%L, 1200, 900, ''accepted'')', :'sub'), 'WORK.INVALID_TRANSITION%',
                   'work.c5_no_time_decrement_path: a correction starts pending or auto-accepted');
select lives_ok(format('select pg_temp.correction(%L, 1200, 900, ''auto_accepted'')', :'sub'),
                'work.c5_no_time_decrement_path: the practitioner may lower their own time (auto-accepted)');
select pg_temp.correction(:'sub', 1200, 2400, 'pending') as tcr \gset
select throws_like(format('select pg_temp.correction(%L, 1200, 2500, ''pending'')', :'sub'), '%uq_time_corrections__one_pending%',
                   'work.time_corrections: one pending correction per session');
select throws_like(format($f$update work.time_corrections set status = 'rejected', decided_by = gen_random_uuid(), decided_at = now(),
                             decision_record_id = gen_random_uuid() where id = %L$f$, :'tcr'),
                   '%ck_time_corrections__rejected%', 'work.time_corrections: a rejection states its reason to the practitioner');
select throws_like(format($f$update work.time_corrections set status = 'accepted', decided_by = gen_random_uuid(), decided_at = now() where id = %L$f$, :'tcr'),
                   '%ck_tcr__dr%', 'work.time_corrections: a human decision is a Decision Record');
select throws_like(format($f$update work.time_corrections set requested_seconds = 3600, delta_seconds = 2400 where id = %L$f$, :'tcr'),
                   'WORK.CORRECTION_IMMUTABLE%', 'work.time_corrections: the request never changes');
update work.time_corrections set status = 'accepted', decided_by = gen_random_uuid(), decided_at = now(), decision_record_id = gen_random_uuid()
 where id = :'tcr';
select throws_like(format($f$update work.time_corrections set status = 'withdrawn' where id = %L$f$, :'tcr'),
                   'WORK.INVALID_TRANSITION%', 'work.time_corrections: a decided correction is final');
select throws_like(format($f$insert into work.time_corrections (session_id, submission_id, brief_id, practitioner_id, logged_seconds, requested_seconds,
                        delta_seconds, reason, threshold_bps, status, cycle_cutoff_at)
                      select work_session_id, id, brief_id, practitioner_id, 10, 20, 10, 'late correction request', 5000, 'auto_accepted', now() - interval '1 day'
                        from work.submissions where id = %L$f$, :'sub_b'),
                   'WORK.EDIT_WINDOW_CLOSED%', 'work.time_corrections: after the pay-cycle cutoff the line is queried instead (E-31)');
select pg_temp.correction(:'sub_b', 600, 700, 'auto_accepted') as tcr_b \gset

-- ---------------------------------------------------------------------------------------------------------
-- Problem reports and skips
-- ---------------------------------------------------------------------------------------------------------
select tests.wrk_open(:'brf2') as wss2 \gset
insert into work.problem_reports (id, ref, lab_org_id, brief_id, item_id, reporter_practitioner_id, reporter_role, category, route, brief_handling,
                                  idempotency_key)
select '0192f2a0-0000-7000-8000-0000000b0001', app.new_ref('RP'), lab_org_id, id, item_id, practitioner_id, 'author', 'harmful_content', 'welfare',
       'hidden_and_held', gen_random_uuid() from work.briefs where id = :'brf2';
insert into work.problem_reports (ref, lab_org_id, brief_id, item_id, reporter_practitioner_id, reporter_role, category, route, brief_handling,
                                  idempotency_key)
select app.new_ref('RP'), lab_org_id, id, item_id, practitioner_id, 'author', 'technical', 'support', 'keep_working', gen_random_uuid()
  from work.briefs where id = :'brf_b';
select throws_like(format($f$insert into work.problem_reports (ref, lab_org_id, brief_id, item_id, reporter_practitioner_id, reporter_role, category,
                        route, brief_handling, idempotency_key)
                      select app.new_ref('RP'), lab_org_id, id, item_id, practitioner_id, 'author', 'unclear_standard', 'standards_author', 'keep_working',
                             gen_random_uuid() from work.briefs where id = %L$f$, :'brf2'),
                   '%ck_problem_reports__%', 'work.problem_reports: an unclear-Standard report names the clause and says why');
select throws_like($$ update work.problem_reports set status = 'resolved', resolution = 'voided', resolved_at = now(), resolved_by = gen_random_uuid()
                      where id = '0192f2a0-0000-7000-8000-0000000b0001' $$,
                   '%ck_problem_reports__note_required%', 'work.problem_reports: a resolution is explained to the reporter');
select throws_like($$ update work.problem_reports set category = 'technical' where id = '0192f2a0-0000-7000-8000-0000000b0001' $$,
                   'WORK.REPORT_IMMUTABLE%', 'work.problem_reports: the category never changes');
update work.problem_reports set status = 'acknowledged', acknowledged_at = now(), acknowledged_by = gen_random_uuid()
 where id = '0192f2a0-0000-7000-8000-0000000b0001';
select throws_like($$ update work.problem_reports set status = 'sent' where id = '0192f2a0-0000-7000-8000-0000000b0001' $$,
                   'WORK.INVALID_TRANSITION%', 'work.problem_reports: acknowledged reports are resolved, never re-sent');
update work.work_sessions set status = 'closed', meter_state = 'stopped', closed_at = now(), close_reason = 'set_aside' where id = :'wss2';
update work.briefs set status = 'set_aside' where id = :'brf2';
insert into work.skips (lab_org_id, brief_id, practitioner_id, reason_code, logged_seconds_at_skip)
select lab_org_id, id, practitioner_id, 'outside_field', 360 from work.briefs where id = :'brf_b';
select throws_like(format($f$insert into work.skips (lab_org_id, brief_id, practitioner_id, reason_code, logged_seconds_at_skip)
                      select lab_org_id, id, practitioner_id, 'too_hard', 0 from work.briefs where id = %L$f$, :'brf2'),
                   '%ck_skips__reason_code%', 'work.skips: skip reasons are the W-01 list');
select tests.assert_append_only('work.skips');

-- ---------------------------------------------------------------------------------------------------------
-- Training progress and projections
-- ---------------------------------------------------------------------------------------------------------
insert into work.training_progress (id, practitioner_id, training_module_id, standard_version_id, engagement_id, lab_org_id, started_at)
values ('0192f2a0-0000-7000-8000-0000000c0001', :'prc', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), :'lab_a', now()),
       ('0192f2a0-0000-7000-8000-0000000c0002', :'prc2', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), :'lab_b', now());
update work.training_progress set status = 'completed', completed_at = now() where id = '0192f2a0-0000-7000-8000-0000000c0001';
select throws_like($$ update work.training_progress set lessons = '{"l1":{}}' where id = '0192f2a0-0000-7000-8000-0000000c0001' $$,
                   'WORK.INVALID_TRANSITION%', 'work.training_progress: a completed module stays completed');
insert into work.work_eligibility (practitioner_id, engagement_id, lab_org_id, placement_status, source_event_id)
values (:'prc', '0192f2a0-0000-7000-8000-0000000e9001', :'lab_a', 'active', gen_random_uuid()),
       (:'prc2', gen_random_uuid(), :'lab_b', 'active', gen_random_uuid());
insert into work.brief_queue_counts (engagement_id, lab_org_id, brief_type_id, ready_count, in_progress_count, as_of)
select '0192f2a0-0000-7000-8000-0000000e9001', :'lab_a', id, 26, 3, now() from work.brief_types where code = 'pairwise';
insert into work.brief_queue_counts (engagement_id, lab_org_id, brief_type_id, ready_count, in_progress_count, as_of)
select gen_random_uuid(), :'lab_b', id, 5, 0, now() from work.brief_types where code = 'pairwise';

-- ---------------------------------------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from work.time_corrections), 2, 'work.rls.time_corrections_owner_reads_own');
select is((select count(*)::int from work.problem_reports), 1, 'work.rls.problem_reports_owner_reads_own');
select is((select count(*)::int from work.skips), 0, 'work.rls.skips_other_practitioner_denied');
select is((select count(*)::int from work.training_progress), 1, 'work.rls.training_progress_owner_reads_own');
select is((select count(*)::int from work.work_eligibility), 1, 'work.rls.work_eligibility_owner_reads_own');
select is((select ready_count from work.brief_queue_counts), 26, 'work.rls.brief_queue_counts_placed_practitioner_reads');
select tests.act_as_practitioner(:'prc2');
select is((select count(*)::int from work.skips), 1, 'work.rls.skips_owner_reads_own');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from work.time_corrections), 2, 'work.rls.time_corrections_staff_scoped_reads_client_only');
select is((select count(*)::int from work.problem_reports), 1, 'work.rls.problem_reports_route_staff_scoped');
select is((select count(*)::int from work.training_progress), 1, 'work.rls.training_progress_staff_scoped');
select is((select count(*)::int from work.brief_queue_counts), 1, 'work.rls.brief_queue_counts_staff_scoped');
select tests.act_as_staff(:'wel');
select is((select count(*)::int from work.problem_reports), 2, 'work.rls.problem_reports_welfare_route_reads');
select tests.act_as_staff(:'ce');
select is((select count(*)::int from work.problem_reports) + (select count(*)::int from work.time_corrections), 0,
          'work.rls.problem_reports_staff_without_grant_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from work.problem_reports) + (select count(*)::int from work.time_corrections)
          + (select count(*)::int from work.work_eligibility), 0,
          'work.c20_lab_views_no_time: labs read reports as categories and counts through queries only');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('work.time_corrections', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('work.problem_reports', :'lab_a', :'lab_b');

select * from finish();
rollback;
