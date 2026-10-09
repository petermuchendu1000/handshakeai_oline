-- Panel specs (L-07), matching policy versions, candidate features, match runs and candidates (14 §2.2, §3.5–§3.8,
-- §4.5, §6.2). Test IDs: staffing.matching_uses_only_allowlisted_factors (database part: a policy names only
-- G1–G13 and T2–T7), staffing.lab_read_models_pseudonymous (database part: labs read no run or candidate row),
-- cross-tenant denial on every tenant table, immutability after confirmation and publication.
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_b']::uuid[]) as dl_b \gset
select tests.make_staff(array['data_owner']) as dow \gset

-- ---------------------------------------------------------------------------------------------------------
-- Panel specs: tenant reads, draft-only edits, immutable once confirmed, one confirmed per project
-- ---------------------------------------------------------------------------------------------------------
insert into staffing.panel_specs (id, lab_org_id, project_id, version_no, places_needed)
values ('0192f2a0-0000-7000-8000-00000005e001', :'lab_a', '0192f2a0-0000-7000-8000-00000000f001', 1, 20);
insert into staffing.panel_spec_requirements (lab_org_id, panel_spec_id, position, kind, strength, criterion)
values (:'lab_a', '0192f2a0-0000-7000-8000-00000005e001', 1, 'field', 'must', '{"field_id":"f"}'),
       (:'lab_a', '0192f2a0-0000-7000-8000-00000005e001', 2, 'language', 'preferred', '{"language":"en"}');
insert into staffing.panel_spec_composition_targets (lab_org_id, panel_spec_id, dimension, category, target_share_bps)
values (:'lab_a', '0192f2a0-0000-7000-8000-00000005e001', 'practice_setting', 'community_hospital', 6000);
select throws_like($$ insert into staffing.panel_spec_composition_targets (lab_org_id, panel_spec_id, dimension, category, target_share_bps)
                      values ('$$ || :'lab_a' || $$', '0192f2a0-0000-7000-8000-00000005e001', 'practice_setting', 'academic_hospital', 5000);
                      set constraints all immediate $$,
                   'STAFFING.COMPOSITION_OVER_100%', 'staffing.panel_spec_composition_targets: shares of one dimension stay within 100%');
select throws_like($$ insert into staffing.panel_spec_composition_targets (lab_org_id, panel_spec_id, dimension, category, target_share_bps)
                      values ('$$ || :'lab_a' || $$', '0192f2a0-0000-7000-8000-00000005e001', 'gender', 'other_value', 100) $$,
                   '%ck_panel_spec_composition_targets__dimension%', 'staffing.panel_spec_composition_targets: protected characteristics are never a dimension');
select throws_like($$ insert into staffing.panel_spec_requirements (lab_org_id, panel_spec_id, position, kind, strength, criterion)
                      values ('$$ || :'lab_b' || $$', '0192f2a0-0000-7000-8000-00000005e001', 3, 'level', 'must', '{}') $$,
                   '%fk_panel_spec_requirements__panel_spec_id%', 'staffing.panel_spec_requirements: rows stay in their spec''s tenant');
update staffing.panel_specs set status = 'confirmed', confirmed_at = now(), confirmed_by = gen_random_uuid()
 where id = '0192f2a0-0000-7000-8000-00000005e001';
select throws_like($$ update staffing.panel_specs set places_needed = 25 where id = '0192f2a0-0000-7000-8000-00000005e001' $$,
                   'STAFFING.SPEC_IMMUTABLE%', 'staffing.panel_specs: a confirmed version never changes');
select throws_like($$ update staffing.panel_spec_requirements set strength = 'must' where position = 2 $$,
                   'STAFFING.SPEC_IMMUTABLE%', 'staffing.panel_spec_requirements: rows of a confirmed spec never change');
select throws_like($$ delete from staffing.panel_specs where id = '0192f2a0-0000-7000-8000-00000005e001' $$,
                   'STAFFING.SPEC_IMMUTABLE%', 'staffing.panel_specs: only drafts are discarded');
select throws_like($$ insert into staffing.panel_specs (lab_org_id, project_id, version_no, status, places_needed, confirmed_at, confirmed_by)
                      values ('$$ || :'lab_a' || $$', '0192f2a0-0000-7000-8000-00000000f001', 2, 'confirmed', 5, now(), gen_random_uuid()) $$,
                   '%uq_panel_specs__one_confirmed%', 'staffing.uniqueness_constraints: one confirmed spec per project');
insert into staffing.panel_specs (lab_org_id, project_id, version_no, places_needed) values (:'lab_b', gen_random_uuid(), 1, 4);
insert into staffing.panel_spec_requirements (lab_org_id, panel_spec_id, position, kind, strength, criterion)
select :'lab_b', id, 1, 'field', 'must', '{}' from staffing.panel_specs where lab_org_id = :'lab_b';
insert into staffing.panel_spec_composition_targets (lab_org_id, panel_spec_id, dimension, category, target_share_bps)
select :'lab_b', id, 'practice_setting', 'in_house', 1000 from staffing.panel_specs where lab_org_id = :'lab_b';

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_project_manager'), :'lab_a');
select is((select count(*)::int from staffing.panel_specs), 1, 'staffing.rls.panel_specs_tenant_reads_own');
select is((select count(*)::int from staffing.panel_spec_requirements), 2, 'staffing.rls.panel_spec_requirements_tenant_reads_own');
select throws_ok($$ update staffing.panel_specs set places_needed = 1 $$, '42501', null, 'staffing.rls.panel_specs_tenant_writes_only_through_commands');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from staffing.panel_specs), 0, 'staffing.rls.panel_specs_tenant_without_permission_denied');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from staffing.panel_specs), 1, 'staffing.rls.panel_specs_staff_scoped_reads_client_only');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('staffing.panel_specs', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('staffing.panel_spec_requirements', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('staffing.panel_spec_composition_targets', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- Matching policy: only published gates and tiers; frozen once published; public when published
-- ---------------------------------------------------------------------------------------------------------
select throws_like($$ insert into staffing.matching_policy_versions (version_no, gates, tiers, parameters, public_summary_key)
                      values (2, '["G1","G2"]', '["T2","T_private_minimum"]', '{}', 'matching_policy.public_summary') $$,
                   'STAFFING.FORBIDDEN_FACTOR%', 'staffing.matching_uses_only_allowlisted_factors: an unknown tier is refused');
select throws_like($$ insert into staffing.matching_policy_versions (version_no, gates, tiers, parameters, public_summary_key)
                      values (2, '["G1","G14"]', '["T2"]', '{}', 'matching_policy.public_summary') $$,
                   'STAFFING.FORBIDDEN_FACTOR%', 'staffing.matching_uses_only_allowlisted_factors: an unknown gate is refused');
select throws_like($$ insert into staffing.matching_policy_versions (version_no, gates, tiers, parameters, public_summary_key)
                      values (2, '["G1"]', '["T2","T2"]', '{}', 'matching_policy.public_summary') $$,
                   'STAFFING.FORBIDDEN_FACTOR%', 'staffing.matching_uses_only_allowlisted_factors: a tier appears once');
select throws_like($$ update staffing.matching_policy_versions set status = 'published', effective_at = now(), published_by = '$$ || :'dow' || $$',
                        second_approver_id = '$$ || :'dow' || $$', decision_record_id = gen_random_uuid() where version_no = 1 $$,
                   '%ck_matching_policy_versions__second_approver%', 'staffing.matching_policy_versions: publication needs two different people');
update staffing.matching_policy_versions set status = 'published', effective_at = now(), published_by = :'dow',
       second_approver_id = gen_random_uuid(), decision_record_id = gen_random_uuid() where version_no = 1;
select throws_like($$ update staffing.matching_policy_versions set tiers = '["T3","T2"]' where version_no = 1 $$,
                   'STAFFING.POLICY_IMMUTABLE%', 'staffing.matching_policy_versions: a published version never changes');
select tests.act_as_anon();
select is((select count(*)::int from staffing.matching_policy_versions), 1, 'staffing.rls.matching_policy_versions_public_reads_published');

-- ---------------------------------------------------------------------------------------------------------
-- Candidate features: system and writer only
-- ---------------------------------------------------------------------------------------------------------
select tests.reset_actor();
insert into staffing.candidate_features (practitioner_id, practitioner_status, level, private_min_rate_minor, private_min_currency,
                                         private_min_rate_unit, refreshed_at)
values (:'prc', 'active', 'practitioner', 8000, 'USD', 'hour', now());
select tests.act_as_practitioner(:'prc');
select throws_ok($$ select * from staffing.candidate_features $$, '42501', null, 'staffing.rls.candidate_features_practitioner_denied');
select tests.act_as_staff(:'dow');
select throws_ok($$ select private_min_rate_minor from staffing.candidate_features $$, '42501', null, 'staffing.rls.candidate_features_staff_denied');
select tests.act_as_system();
select is((select private_min_rate_minor from staffing.candidate_features), 8000::bigint, 'staffing.rls.candidate_features_system_reads');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Match runs and candidates: staff in scope, practitioner own row, never labs; factor values frozen
-- ---------------------------------------------------------------------------------------------------------
insert into staffing.match_runs (id, lab_org_id, engagement_id, project_id, panel_spec_id, policy_version_id, trigger, places_open, started_at)
select '0192f2a0-0000-7000-8000-0000000a7001', :'lab_a', gen_random_uuid(), '0192f2a0-0000-7000-8000-00000000f001',
       '0192f2a0-0000-7000-8000-00000005e001', id, 'manual', 2, now() from staffing.matching_policy_versions where version_no = 1;
insert into staffing.match_runs (lab_org_id, engagement_id, project_id, policy_version_id, trigger, places_open, started_at)
select :'lab_b', gen_random_uuid(), gen_random_uuid(), id, 'manual', 1, now() from staffing.matching_policy_versions where version_no = 1;
insert into staffing.match_candidates (id, lab_org_id, match_run_id, practitioner_id, eligibility, gate_results, t2_band, t6_tiebreak, rank_position, reasons)
values ('0192f2a0-0000-7000-8000-0000000a7101', :'lab_a', '0192f2a0-0000-7000-8000-0000000a7001', :'prc', 'eligible', '[]', 3, repeat('a', 64), 1,
        '[{"code":"meets_all_preferred","params":{},"audience":"both"},{"code":"staff_note","params":{},"audience":"staff"}]'),
       ('0192f2a0-0000-7000-8000-0000000a7102', :'lab_a', '0192f2a0-0000-7000-8000-0000000a7001', :'prc2', 'ineligible',
        '[{"gate":"G8","passed":false,"reasons":[{"code":"below_private_minimum","params":{},"audience":"practitioner"}]}]', 0, repeat('b', 64), null, '[]');
insert into staffing.match_candidates (lab_org_id, match_run_id, practitioner_id, eligibility, gate_results, t2_band, t6_tiebreak, rank_position, reasons)
select :'lab_b', id, :'prc', 'eligible', '[]', 3, repeat('c', 64), 1, '[]' from staffing.match_runs where lab_org_id = :'lab_b';
select throws_like($$ update staffing.match_candidates set status = 'offered', offer_id = null where id = '0192f2a0-0000-7000-8000-0000000a7102' $$,
                   '%ck_match_candidates__%', 'staffing.match_candidates: ineligible rows never move past proposed');
select throws_like($$ update staffing.match_candidates set t2_band = 2 where id = '0192f2a0-0000-7000-8000-0000000a7101' $$,
                   'STAFFING.RUN_IMMUTABLE%', 'staffing.match_candidates: factor values and reasons never change');
select throws_like($$ update staffing.match_candidates set status = 'skipped' where id = '0192f2a0-0000-7000-8000-0000000a7101' $$,
                   '%ck_match_candidates__skipped%', 'staffing.match_candidates: skipping a higher rank needs a MATCH-SKIP reason');
update staffing.match_runs set status = 'completed', completed_at = now(), input_sha256 = repeat('d', 64) where id = '0192f2a0-0000-7000-8000-0000000a7001';
select throws_like($$ update staffing.match_runs set eligible_n = 7 where id = '0192f2a0-0000-7000-8000-0000000a7001' $$,
                   'STAFFING.RUN_IMMUTABLE%', 'staffing.match_runs: results freeze when the run completes');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from staffing.match_candidates), 2, 'staffing.rls.match_candidates_owner_reads_own');
select is((select jsonb_array_length(reasons) from staffing.own_match_explanations_v where match_candidate_id = '0192f2a0-0000-7000-8000-0000000a7101'), 1,
          'staffing.own_match_explanations_v: staff-only reasons are not shown to the practitioner');
select is((select count(*)::int from staffing.match_runs), 0, 'staffing.rls.match_runs_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from staffing.match_candidates) + (select count(*)::int from staffing.match_runs), 0,
          'staffing.lab_read_models_pseudonymous: labs read no match run or candidate row (C20)');
select tests.act_as_staff(:'dl_b');
select is((select count(*)::int from staffing.match_candidates), 1, 'staffing.rls.match_candidates_staff_scoped_reads_client_only');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('staffing.match_runs', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('staffing.match_candidates', :'lab_a', :'lab_b');

select * from finish();
rollback;
