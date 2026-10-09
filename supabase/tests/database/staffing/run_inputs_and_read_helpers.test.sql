-- Module 14 build migration 20261009140000: match_run_inputs (append-only, staff-scoped), the practitioner's agreement
-- column on ending notices, and the narrow security-definer read helpers (14 §4.4, §4.5.8, §4.5.10, §6.2; X10, C20).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.lab_admin(:'lab_a') as lab_a_admin \gset
select tests.lab_admin(:'lab_b') as lab_b_admin \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl \gset
select tests.stf_panel(true, 3) as pnl \gset
select tests.stf_placement(:'lab_a', :'prc', 9500) as plc \gset
select engagement_id as eng from staffing.placements where id = :'plc' \gset

insert into staffing.match_runs (id, lab_org_id, engagement_id, project_id, policy_version_id, trigger, places_open, started_at)
select '0192f2a0-0000-7000-8000-0000000b7001', :'lab_a', :'eng', gen_random_uuid(), id, 'manual', 6, now() from staffing.matching_policy_versions where version_no = 1;
insert into staffing.match_candidates (lab_org_id, match_run_id, practitioner_id, eligibility, gate_results, t2_band, t6_tiebreak, rank_position, reasons)
values (:'lab_a', '0192f2a0-0000-7000-8000-0000000b7001', :'prc', 'eligible', '[]', 3, repeat('a', 64), 1, '[]'),
       (:'lab_a', '0192f2a0-0000-7000-8000-0000000b7001', :'prc2', 'eligible', '[]', 2, repeat('b', 64), 2, '[]');
update staffing.match_runs set status = 'completed', input_sha256 = repeat('c', 64), completed_at = now(), evaluated_n = 2, eligible_n = 2
 where id = '0192f2a0-0000-7000-8000-0000000b7001';
insert into staffing.match_run_inputs (match_run_id, lab_org_id, snapshot, snapshot_sha256)
values ('0192f2a0-0000-7000-8000-0000000b7001', :'lab_a', '{"engagement":{}}', repeat('d', 64));

-- match_run_inputs
select tests.assert_append_only('staffing.match_run_inputs');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('staffing.match_run_inputs'), 0, 'staffing.match_run_inputs: practitioners read no run snapshot');
select tests.act_as_lab(:'lab_a_admin', :'lab_a');
select is(tests.visible_count('staffing.match_run_inputs'), 0, 'staffing.match_run_inputs: labs read no run snapshot (C20)');
select tests.act_as_staff(:'dl');
select is(tests.visible_count('staffing.match_run_inputs'), 1, 'staffing.match_run_inputs: staff with matching:read in client scope read the snapshot');
select tests.reset_actor();

-- practitioner agreement column (R-060)
select has_column('staffing', 'ending_notices', 'practitioner_agreement_dr_id', 'staffing.ending_notices: practitioner_agreement_dr_id exists (35 R-060)');

-- engagement_staffing_counts
select tests.act_as_lab(:'lab_a_admin', :'lab_a');
select is((select active from staffing.engagement_staffing_counts(:'lab_a', :'eng')), 1, 'staffing.lab_read_models_pseudonymous: own tenant reads stage counts');
select is((select count(*)::int from staffing.engagement_staffing_counts(:'lab_b', :'eng')), 0, 'staffing.lab_read_models_pseudonymous: another tenant reads nothing');
select tests.act_as_lab(:'lab_b_admin', :'lab_b');
select is((select count(*)::int from staffing.engagement_staffing_counts(:'lab_a', :'eng')), 0, 'staffing.lab_read_models_pseudonymous: a foreign lab cannot read the counts');
select is_empty($$ select 1 from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
                    where r.routine_schema = 'staffing' and r.routine_name in ('engagement_staffing_counts','panel_builder_counts','invite_by_code')
                      and p.parameter_mode = 'OUT' and p.parameter_name like '%practitioner%' $$,
                'staffing.lab_read_models_pseudonymous: no read helper returns a practitioner id');
select tests.reset_actor();

-- invite_by_code (anonymous)
insert into staffing.referral_codes (referrer_practitioner_id, panel_id, code, referrer_display, monthly_use_cap, bonus_terms_version_ref)
values (:'prc', :'pnl', '7K2QMA9XE1', 'colleague_in_field', 10, 'S-20@1');
select tests.act_as_anon();
select is((select referrer_display from staffing.invite_by_code('7K2QMA9XE1')), 'colleague_in_field', 'staffing.invite_by_code: anonymous reads the display option');
select is((select count(*)::int from staffing.invite_by_code('not-a-code')), 0, 'staffing.invite_by_code: a malformed code reads nothing');
select tests.reset_actor();

-- own_run_summary and own_candidate_features
insert into staffing.candidate_features (practitioner_id, practitioner_status, level, refreshed_at) values (:'prc', 'active', 'practitioner', now()), (:'prc2', 'active', 'practitioner', now());
select tests.act_as_practitioner(:'prc');
select is((select places_open from staffing.own_run_summary(:'eng')), 6, 'staffing.own_run_summary: counts of a run the caller was evaluated in');
select is((select count(*)::int from staffing.own_candidate_features()), 1, 'staffing.own_candidate_features: exactly the caller''s own row');
select is((select practitioner_id from staffing.own_candidate_features()), :'prc'::uuid, 'staffing.own_candidate_features: never another practitioner');
select tests.act_as_practitioner(:'prc2');
select is((select count(*)::int from staffing.own_run_summary(gen_random_uuid())), 0, 'staffing.own_run_summary: nothing for a run the caller was not in');
select tests.reset_actor();

select * from finish();
rollback;
