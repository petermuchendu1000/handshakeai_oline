-- Agreement methods, ceiling references, runs, snapshots, rating observations, item verdicts, pilots and the
-- reporting views (16 §2.2, §3.9, §3.12, §4.4, §4.7, §4.8, §6.2, §10.1): quality.c16.lab_figure_has_ci_n_ceiling,
-- quality.c6.agreement_run_is_reproducible (database part: a snapshot carries its run's method version and input
-- hash and a computed run's input never changes), quality.x10.lab_reads_pseudonymous_and_suppressed (database
-- part), quality.item_verdict.append_only, quality.c3.gold_comparison_same_standard_version (pilot part),
-- reporting views for 20 (app_system only, security_invoker), cross-tenant denial.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(71);

\set fld '01920000-0000-7000-8000-00000000f001'
\set sv '01920000-0000-7000-8000-0000000005a1'
\set sv2 '01920000-0000-7000-8000-0000000005a2'
\set prj '01920000-0000-7000-8000-00000000d001'
\set eng '01920000-0000-7000-8000-00000000e001'
\set agm '01920000-0000-7000-8000-00000000a501'
\set agm2 '01920000-0000-7000-8000-00000000a502'
\set run '01920000-0000-7000-8000-00000000a601'
\set item '01920000-0000-7000-8000-00000000a701'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_staff(array['data_owner']) as data_owner \gset

-- ---------------------------------------------------------------------------------------------------------
-- Methods and ceiling references are public once published (M-33, L-11)
-- ---------------------------------------------------------------------------------------------------------
-- Migration 20261009160300 seeds the canonical active `AGR-1` so ComputeAgreement has an active method at rest, and
-- `agreement_methods` is append-only (`agreement_methods__no_delete`) with one active version per key
-- (`uq_agreement_methods__one_active`). This file therefore exercises the publish DR guard, the activation and the
-- freeze-after-publish trigger on its own method key `TST` instead of a second `AGR` lineage; the seeded AGR-1 stays
-- exactly as the migration left it, and the public-read count below accounts for it.
insert into quality.agreement_methods (id, method_key, version_no, spec, spec_sha256, plain_summary)
values (:'agm', 'TST', 1, '{"primary":"krippendorff_alpha"}', repeat('a', 64), 'Krippendorff''s alpha with bootstrap CI.'),
       (:'agm2', 'TST', 2, '{"primary":"krippendorff_alpha","v":2}', repeat('b', 64), 'Draft of the next method version.');
select throws_like(format($$ update quality.agreement_methods set status = 'active' where id = %L $$, :'agm'),
                   '%ck_agreement_methods__published%', 'quality.agreement_methods.publish_needs_approver_and_dr: METHOD/publish is a DR (C6)');
update quality.agreement_methods set status = 'active', approved_by_user_id = :'data_owner', decision_record_id = gen_random_uuid(), activated_at = now() where id = :'agm';
select throws_like(format($$ update quality.agreement_methods set spec = '{}' where id = %L $$, :'agm'),
                   'QUALITY.VERSION_FROZEN%', 'quality.agreement_methods.immutable_after_publish');
select throws_like($$ insert into quality.ceiling_references (label, citation, statistic, value_bps, task_family) values ('Ref', 'short', 'cohen_kappa', 6000, 'pairwise') $$,
                   '%ck_ceiling_references__citation%', 'quality.ceiling_references.never_without_citation (L-11)');
insert into quality.ceiling_references (id, label, citation, statistic, value_bps, task_family)
values ('01920000-0000-7000-8000-00000000a801', 'Published human-human agreement', 'Example Author et al., Example Journal of Evaluation, volume 1, 2026.', 'krippendorff_alpha', 7000, 'pairwise, medicine');
select tests.act_as_anon();
-- Two non-draft rows: the seeded AGR-1 and this file's TST-1. TST-2 is a draft and must stay invisible.
select is((select count(*)::int from quality.agreement_methods), 2, 'quality.rls.agreement_methods_public_reads_published_only');
select is((select count(*)::int from quality.ceiling_references), 1, 'quality.rls.ceiling_references_public_reads');
select throws_ok($$ select * from quality.agreement_snapshots $$, '42501', null, 'quality.rls.agreement_snapshots_anon_denied');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Runs and snapshots (C6, C16)
-- ---------------------------------------------------------------------------------------------------------
insert into quality.agreement_runs (id, lab_org_id, project_id, trigger, method_version_id, as_of, seed_hex)
values (:'run', :'lab_a', :'prj', 'schedule_daily', :'agm', now(), repeat('5', 32));
select throws_like(format($$ update quality.agreement_runs set status = 'completed', completed_at = now() where id = %L $$, :'run'),
                   'QUALITY.INVALID_TRANSITION%', 'quality.agreement_runs.state_machine: a queued run is not completed');
update quality.agreement_runs set status = 'running', started_at = now(), input_sha256 = repeat('d', 64), observation_count = 600 where id = :'run';

-- Inserts a snapshot of the run; p_extra overrides columns.
create function pg_temp.snapshot(p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb;
begin
  v := jsonb_build_object('id', gen_random_uuid(), 'run_id', current_setting('t.run'), 'lab_org_id', current_setting('t.lab_a'),
         'metric_kind', 'panel_agreement', 'scope_kind', 'project', 'scope_key', 'project=' || current_setting('t.prj'),
         'project_id', current_setting('t.prj'), 'period_end', now(), 'coefficient', 'krippendorff_alpha', 'scale_kind', 'nominal',
         'value', 0.71, 'ci_low', 0.64, 'ci_high', 0.77, 'ci_method', 'bootstrap_bca', 'confidence_bps', 9500, 'bootstrap_replicates', 2000,
         'n_units', 180, 'n_raters', 12, 'n_items', 180, 'prevalence_flag', false, 'ceiling_kind', 'none', 'target_status', 'not_set',
         'reporting_state', 'reportable', 'method_version_id', current_setting('t.agm'), 'input_sha256', repeat('d', 64), 'recorded_at', now()) || p_extra;
  insert into quality.agreement_snapshots select * from jsonb_populate_record(null::quality.agreement_snapshots, v);
  return (v ->> 'id')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.run', :'run', true), set_config('t.lab_a', :'lab_a', true), set_config('t.prj', :'prj', true), set_config('t.agm', :'agm', true);

select pg_temp.snapshot() as snap \gset
select lives_ok($$ select pg_temp.snapshot('{"metric_kind":"gold_accuracy","coefficient":"proportion","ci_method":"wilson","bootstrap_replicates":null,"scope_key":"project=g"}') $$,
                'quality.c16.lab_figure_has_ci_n_ceiling: an accuracy figure with its Wilson interval');
select throws_like($$ select pg_temp.snapshot('{"scope_key":"x1","ci_low":null}') $$, '%ck_agreement_snapshots__reportable_has_ci_n%',
                   'quality.c16.lab_figure_has_ci_n_ceiling: a reportable figure carries its CI');
select throws_like($$ select pg_temp.snapshot('{"scope_key":"x2","n_raters":null}') $$, '%ck_agreement_snapshots__reportable_has_ci_n%',
                   'quality.c16.lab_figure_has_ci_n_ceiling: a reportable figure carries n raters');
select throws_like($$ select pg_temp.snapshot('{"scope_key":"x3","ci_method":"none","bootstrap_replicates":null}') $$, '%ck_agreement_snapshots__reportable_has_ci_n%',
                   'quality.c16.lab_figure_has_ci_n_ceiling: a reportable figure is never shown without an interval');
select throws_like($$ select pg_temp.snapshot('{"scope_key":"x4","ceiling_kind":"project_measured"}') $$, '%ck_agreement_snapshots__ceiling_source%',
                   'quality.c16.lab_figure_has_ci_n_ceiling: a measured ceiling cites its ceiling snapshot');
select lives_ok($$ select pg_temp.snapshot('{"scope_key":"x5","ceiling_kind":"published_reference","ceiling_reference_id":"01920000-0000-7000-8000-00000000a801","ceiling_status":"consistent"}') $$,
                'quality.c16.lab_figure_has_ci_n_ceiling: a published reference is a labelled ceiling');
select throws_like($$ select pg_temp.snapshot('{"scope_key":"x6","reporting_state":"not_computable"}') $$, '%ck_agreement_snapshots__not_computable%',
                   'quality.c16.lab_figure_has_ci_n_ceiling: a not-computable scope shows no number (never 1.0, §10.2)');
select lives_ok($$ select pg_temp.snapshot('{"scope_key":"x7","reporting_state":"not_computable","value":null,"ci_low":null,"ci_high":null,"ci_method":"none","bootstrap_replicates":null}') $$,
                'quality.c16.lab_figure_has_ci_n_ceiling: an explicit not_computable state');
select throws_like($$ select pg_temp.snapshot('{"scope_key":"x8","target_status":"meets"}') $$, '%ck_agreement_snapshots__target%',
                   'quality.c16.lab_figure_has_ci_n_ceiling: a target status cites its target');
select throws_like(format($$ select pg_temp.snapshot('{"scope_key":"x9","method_version_id":"%s"}') $$, :'agm2'), 'QUALITY.SNAPSHOT_RUN_MISMATCH%',
                   'quality.c6.agreement_run_is_reproducible: a snapshot carries its run''s method version');
select throws_like($$ select pg_temp.snapshot(jsonb_build_object('scope_key', 'x10', 'input_sha256', repeat('e', 64))) $$, 'QUALITY.SNAPSHOT_RUN_MISMATCH%',
                   'quality.c6.agreement_run_is_reproducible: a snapshot carries its run''s input hash');
-- Person-scoped figures: the subject and staff read them; labs read aggregate scopes only (C20, X10).
select pg_temp.snapshot(jsonb_build_object('scope_key', 'practitioner=p', 'scope_kind', 'practitioner', 'metric_kind', 'observed_agreement',
                                           'coefficient', 'percent_agreement', 'subject_practitioner_id', :'prc')) as snap_person \gset
select throws_like($$ select pg_temp.snapshot('{"scope_key":"p2","scope_kind":"practitioner"}') $$, '%ck_agreement_snapshots__person_scope%',
                   'quality.agreement_snapshots.person_scope_names_its_subject');
update quality.agreement_runs set status = 'completed', completed_at = now() where id = :'run';
select throws_like($$ select pg_temp.snapshot('{"scope_key":"late"}') $$, 'QUALITY.RUN_NOT_RUNNING%',
                   'quality.c6.agreement_run_is_reproducible: a completed run takes no more snapshots');
select throws_like(format($$ update quality.agreement_runs set input_sha256 = repeat('f', 64) where id = %L $$, :'run'),
                   'QUALITY.RUN_INPUT_FROZEN%', 'quality.c6.agreement_run_is_reproducible: the frozen input of a run never changes');
select * from tests.assert_append_only('quality.agreement_snapshots');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from quality.agreement_snapshots where scope_kind = 'project'), 4,
          'quality.x10.lab_reads_pseudonymous_and_suppressed: the lab reads its project figures');
select is((select count(*)::int from quality.agreement_snapshots where scope_kind = 'practitioner'), 0,
          'quality.x10.lab_reads_pseudonymous_and_suppressed: no per-practitioner figure without quality:read_practitioner (L-12, v1)');
select is((select count(*)::int from quality.rating_observations), 0,
          'quality.x10.lab_reads_pseudonymous_and_suppressed: labs never read rating observations (per-rater rows)');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from quality.agreement_snapshots), 1, 'quality.rls.agreement_snapshots_subject_reads_own_figure');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from quality.agreement_snapshots), 5, 'quality.rls.agreement_snapshots_staff_reads');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views for 20 (34 §6.3, 20 §8.2): app_system only, security_invoker, row-grain
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_system();
select is((select count(*)::int from quality.rv_project_agreement where is_latest_for_scope), 1,
          'quality.rv_project_agreement: one latest project-scope panel agreement row');
select is((select method_key || ':' || method_version_no || ':' || n_raters from quality.rv_project_agreement where is_latest_for_scope), 'TST:1:12',
          'quality.rv_project_agreement: each row names its method version and n raters (LG-IAA)');
select is((select count(*)::int from quality.rv_project_gold_accuracy), 1, 'quality.rv_project_gold_accuracy: project-scope accuracy rows (LG-GOLD)');
select lives_ok($$ select * from quality.rv_review_challenges $$, 'quality.rv_review_challenges: readable by app_system (LG-REF-REV, LG-CHAL-SLA)');
select lives_ok($$ select * from quality.rv_review_coverage $$, 'quality.rv_review_coverage: readable by app_system');
select tests.act_as_staff(:'qa');
select throws_ok($$ select * from quality.rv_project_agreement $$, '42501', null, 'quality.rv_project_agreement: never read by a request role (20 §8.2 rule 2)');
select tests.reset_actor();
select is((select count(*)::int from pg_class c where c.relnamespace = 'quality'::regnamespace and c.relkind = 'v' and c.relname like 'rv\_%'
            and c.reloptions @> array['security_invoker=true','security_barrier=true']), 4,
          'quality.reporting_views.security_invoker_and_barrier (35 R-007)');

-- ---------------------------------------------------------------------------------------------------------
-- Rating observations: one value per unit, staff and system only (§4.8.2)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.observation(p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb;
begin
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', current_setting('t.lab_a'), 'project_id', current_setting('t.prj'),
         'item_id', gen_random_uuid(), 'unit_key', 'pref', 'scale_kind', 'nominal', 'scale_key', 'pref_dir3', 'value_cat', 'A',
         'rater_practitioner_id', gen_random_uuid(), 'rater_role', 'author', 'source_type', 'submission', 'source_id', gen_random_uuid(),
         'submission_revision_no', 1, 'is_first_revision', true, 'is_final', true, 'is_independent', true, 'purpose', 'production',
         'standard_version_id', gen_random_uuid(), 'field_id', gen_random_uuid(), 'brief_type', 'pairwise', 'excluded', false,
         'observed_at', now(), 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.rating_observations select * from jsonb_populate_record(null::quality.rating_observations, v);
  return (v ->> 'id')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;
select pg_temp.observation();
select throws_like($$ select pg_temp.observation('{"value_num":2}') $$, '%ck_rating_observations__one_value%',
                   'quality.rating_observations.one_value_matching_scale');
select throws_like($$ select pg_temp.observation('{"unit_key":"free text"}') $$, '%ck_rating_observations__unit_key%',
                   'quality.rating_observations.unit_keys_from_the_method');
select throws_like($$ select pg_temp.observation('{"is_first_revision":true,"submission_revision_no":2}') $$, '%ck_rating_observations__first_revision%',
                   'quality.stats.independence_rules: only a first revision is flagged first (Q-INV-8)');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from quality.rating_observations), 1, 'quality.rls.rating_observations_staff_reads');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Item verdicts: versions without gaps, append-only (Q-INV-18)
-- ---------------------------------------------------------------------------------------------------------
insert into quality.item_verdicts (id, lab_org_id, item_id, version_no, verdict, how_reached, source_submission_ids, standard_version_id, finalised_reason)
values ('01920000-0000-7000-8000-00000000a901', :'lab_a', :'item', 1, '{"pref":"A"}', 'unanimous', array[gen_random_uuid(), gen_random_uuid()], :'sv', 'initial');
select throws_like(format($$ insert into quality.item_verdicts (lab_org_id, item_id, version_no, verdict, how_reached, source_submission_ids, standard_version_id, finalised_reason)
                             values (%L, %L, 2, '{"pref":"B"}', 'majority', array[gen_random_uuid()], %L, 'challenge_outcome') $$, :'lab_a', :'item', :'sv'),
                   'QUALITY.VERDICT_VERSION_GAP%', 'quality.item_verdict.append_only: a new version supersedes the previous one');
select throws_like(format($$ insert into quality.item_verdicts (lab_org_id, item_id, version_no, supersedes_id, verdict, how_reached, source_submission_ids, standard_version_id, finalised_reason)
                             values (%L, %L, 3, '01920000-0000-7000-8000-00000000a901', '{"pref":"B"}', 'majority', array[gen_random_uuid()], %L, 'challenge_outcome') $$, :'lab_a', :'item', :'sv'),
                   'QUALITY.VERDICT_VERSION_GAP%', 'quality.item_verdict.append_only: versions have no gaps; the current verdict is the highest');
select throws_like(format($$ insert into quality.item_verdicts (lab_org_id, item_id, version_no, supersedes_id, verdict, how_reached, source_submission_ids, standard_version_id, finalised_reason)
                             values (%L, %L, 2, '01920000-0000-7000-8000-00000000a901', '{"pref":"B"}', 'referee', array[gen_random_uuid()], %L, 'challenge_outcome') $$, :'lab_a', :'item', :'sv'),
                   '%ck_item_verdicts__deciding_review%', 'quality.item_verdicts.referee_verdict_names_its_review (§4.4)');
select lives_ok(format($$ insert into quality.item_verdicts (lab_org_id, item_id, version_no, supersedes_id, verdict, how_reached, source_submission_ids, standard_version_id, finalised_reason)
                          values (%L, %L, 2, '01920000-0000-7000-8000-00000000a901', '{"pref":"B"}', 'majority', array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()], %L, 'challenge_outcome') $$, :'lab_a', :'item', :'sv'),
                'quality.item_verdict.append_only: a challenge outcome writes version 2');
select * from tests.assert_append_only('quality.item_verdicts');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from quality.item_verdicts), 2, 'quality.rls.item_verdicts_lab_content_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is((select count(*)::int from quality.item_verdicts), 0, 'quality.rls.item_verdicts_lab_without_content_read_denied');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('quality.item_verdicts', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- Pilots (L-10): same Standard version for the reference set, decision with note and DR, criteria frozen
-- ---------------------------------------------------------------------------------------------------------
insert into quality.gold_sets (id, lab_org_id, project_id, field_id, brief_type, name, source, purpose)
values ('01920000-0000-7000-8000-00000000ab01', :'lab_a', :'prj', :'fld', 'pairwise', 'Lab references', 'client', 'production_reference');
insert into quality.gold_set_versions (id, lab_org_id, gold_set_id, version_no, standard_version_id)
values ('01920000-0000-7000-8000-00000000ab11', :'lab_a', '01920000-0000-7000-8000-00000000ab01', 1, :'sv');
insert into quality.gold_items (id, lab_org_id, gold_set_version_id, item_id)
values ('01920000-0000-7000-8000-00000000ab21', :'lab_a', '01920000-0000-7000-8000-00000000ab11', gen_random_uuid());
select throws_like(format($$ insert into quality.pilot_rounds (lab_org_id, project_id, engagement_id, round_no, standard_version_id, gold_set_version_id,
                               planned_item_count, practitioner_count, referee_count) values (%L, %L, %L, 1, %L, '01920000-0000-7000-8000-00000000ab11', 200, 12, 3) $$,
                          :'lab_a', :'prj', :'eng', :'sv2'),
                   'QUALITY.GOLD_VERSION_MISMATCH%', 'quality.c3.gold_comparison_same_standard_version: pilot references are bound to the pilot''s Standard version');
insert into quality.pilot_rounds (id, lab_org_id, project_id, engagement_id, round_no, standard_version_id, gold_set_version_id, planned_item_count, practitioner_count, referee_count)
values ('01920000-0000-7000-8000-00000000ac01', :'lab_a', :'prj', :'eng', 1, :'sv', '01920000-0000-7000-8000-00000000ab11', 200, 12, 3);
\set pilot '01920000-0000-7000-8000-00000000ac01'
update quality.pilot_rounds set status = 'in_progress', started_at = now() where id = :'pilot';
select throws_like(format($$ update quality.pilot_rounds set status = 'results_ready' where id = %L $$, :'pilot'),
                   '%ck_pilot_rounds__results_ready%', 'quality.pilot_rounds.results_ready_cites_its_run');
update quality.pilot_rounds set status = 'results_ready', results_run_id = :'run', results_ready_at = now() where id = :'pilot';
select throws_like(format($$ insert into quality.pilot_criterion_results (lab_org_id, pilot_round_id, sow_version_id, criterion_key, criterion_text, metric, target, status)
                             values (%L, %L, gen_random_uuid(), 'agreement_min', 'Agreement at least 0.6', 'agreement', '{"op":"gte","value":0.6}', 'met') $$, :'lab_a', :'pilot'),
                   '%ck_pilot_criterion_results__measured%', 'quality.pilot_criterion_results.met_only_when_measured (§4.8.10)');
insert into quality.pilot_criterion_results (lab_org_id, pilot_round_id, sow_version_id, criterion_key, criterion_text, metric, target, observed, evidence_snapshot_id, status)
values (:'lab_a', :'pilot', gen_random_uuid(), 'agreement_min', 'Agreement at least 0.6', 'agreement', '{"op":"gte","value":0.6}',
        '{"value":0.71,"ci_low":0.64,"ci_high":0.77,"n":180}', :'snap', 'met');
select throws_like(format($$ update quality.pilot_rounds set status = 'decided', decision = 'go', decided_by_user_id = %L, decision_record_id = gen_random_uuid(), decided_at = now(), decision_note = 'Go.' where id = %L $$,
                          tests.lab_member(:'lab_a', 'lab_researcher'), :'pilot'),
                   '%ck_pilot_rounds__decision_note%', 'quality.pilot_rounds.decision_needs_a_note (L-10, 20 characters)');
update quality.pilot_rounds set status = 'decided', decision = 'go', decided_by_user_id = tests.lab_member(:'lab_a', 'lab_researcher'),
       decision_record_id = gen_random_uuid(), decided_at = now(), decision_note = 'Agreement and accuracy meet the SOW exit criteria.' where id = :'pilot';
select throws_like(format($$ update quality.pilot_criterion_results set status = 'not_met' where pilot_round_id = %L $$, :'pilot'),
                   'QUALITY.PILOT_CLOSED%', 'quality.pilot_criterion_results.frozen_after_decision');
select throws_like(format($$ update quality.pilot_rounds set decision = 'stop' where id = %L $$, :'pilot'),
                   'QUALITY.PILOT_CLOSED%', 'quality.pilot_rounds.decision_is_final');
insert into quality.quality_texts (text_sha256, lab_org_id, body) values (quality.sha256_hex('Our reference was wrong for this item.'), :'lab_a', 'Our reference was wrong for this item.');
insert into quality.reference_disagreement_actions (lab_org_id, pilot_round_id, gold_item_id, action, note_sha256, acted_by_user_id)
values (:'lab_a', :'pilot', '01920000-0000-7000-8000-00000000ab21', 'reference_wrong', quality.sha256_hex('Our reference was wrong for this item.'), tests.lab_member(:'lab_a', 'lab_researcher'));
select * from tests.assert_append_only('quality.reference_disagreement_actions');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from quality.quality_texts), 1, 'quality.rls.quality_texts_lab_reads_text_of_its_own_action');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('quality.pilot_rounds', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('quality.agreement_snapshots', :'lab_a', :'lab_b');

select * from finish();
rollback;
