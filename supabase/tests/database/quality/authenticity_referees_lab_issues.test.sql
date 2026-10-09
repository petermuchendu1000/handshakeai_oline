-- Authenticity signals and investigations, Referee assignments and calibration flags, lab issues, and the v2
-- tables (16 §2.2, §3.5, §3.10, §3.11, §3.13, §4.10–§4.12, §6.2, §10.1):
-- quality.c16.restriction_proposal_requires_evidence_standard, quality.c9.signal_sources_allowlisted
-- (30 §: quality.c9.signal_sources_allowlist), quality.c4.module_never_restricts (database part),
-- quality.c20.no_lab_command_targets_individual (database part: lab feedback is routed, internal threads hidden),
-- RLS by audience and cross-tenant denial.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(86);

\set fld '01920000-0000-7000-8000-00000000f001'
\set fld2 '01920000-0000-7000-8000-00000000f002'
\set prj '01920000-0000-7000-8000-00000000d001'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as subject \gset
select tests.make_practitioner('referee') as referee \gset
select tests.make_practitioner('referee') as referee2 \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_staff(array['ts_investigator']) as tsi \gset
select tests.make_staff(array['support_agent']) as support \gset
select tests.make_staff(array['legal_approver']) as legal \gset

-- ---------------------------------------------------------------------------------------------------------
-- C9: signal types and sources from the allowlist only; details are statistics only (16 §4.10)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.signal(p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb;
begin
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', current_setting('t.lab_a'), 'subject_practitioner_id', current_setting('t.subject'),
         'submission_id', gen_random_uuid(), 'signal_type', 'time_length_anomaly', 'signal_class', 'process', 'strength', 'weak',
         'score', 3.7, 'rule_id', 'AU-1.time_length', 'rule_version', 'AU-1', 'details', '{"robust_z":3.7,"n":64}'::jsonb, 'status', 'recorded',
         'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.authenticity_signals select * from jsonb_populate_record(null::quality.authenticity_signals, v);
  return (v ->> 'id')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.lab_a', :'lab_a', true), set_config('t.subject', :'subject', true);

select throws_like($$ select pg_temp.signal('{"signal_type":"keystroke_cadence"}') $$, '%ck_authenticity_signals__signal_%',
                   'quality.c9.signal_sources_allowlisted: a signal type outside the allowlist is refused');
select throws_like($$ select pg_temp.signal('{"signal_type":"screenshot_match"}') $$, '%ck_authenticity_signals__signal_%',
                   'quality.c9.signal_sources_allowlist: no screenshot-based signal exists (30 control table)');
select throws_like($$ select pg_temp.signal('{"signal_class":"detector"}') $$, '%ck_authenticity_signals__signal_class%',
                   'quality.c9.signal_sources_allowlisted: each type has its fixed class');
select throws_like($$ select pg_temp.signal('{"details":{"keystrokes_per_minute":310}}') $$, '%ck_authenticity_signals__details_statistics_only%',
                   'quality.c9.signal_sources_allowlisted: no keystroke data in signal details');
select throws_like($$ select pg_temp.signal('{"details":{"clipboard_paste_count":4}}') $$, '%ck_authenticity_signals__details_statistics_only%',
                   'quality.c9.signal_sources_allowlisted: no clipboard data in signal details');
select throws_like($$ select pg_temp.signal(jsonb_build_object('details', jsonb_build_object('robust_z', 3.9, 'note', repeat('x', 200)))) $$,
                   '%ck_authenticity_signals__details_statistics_only%', 'quality.c9.signal_sources_allowlisted: no free text or content in signal details');
select throws_like($$ select pg_temp.signal('{"signal_type":"referee_suspicion","signal_class":"human","rule_id":null,"rule_version":null}') $$,
                   '%ck_authenticity_signals__human_reporter%', 'quality.authenticity_signals.human_signal_names_its_reporter');
select pg_temp.signal() as s_process \gset
select pg_temp.signal('{"signal_type":"stylistic_shift","signal_class":"detector","rule_id":"det.style","rule_version":"v1","details":{"distance":0.42}}') as s_detector \gset
select pg_temp.signal(jsonb_build_object('signal_type', 'referee_suspicion', 'signal_class', 'human', 'rule_id', null, 'rule_version', null,
                                         'strength', 'moderate', 'reported_by_user_id', tests.practitioner_user(:'referee'), 'details', '{}'::jsonb)) as s_human \gset
select pg_temp.signal(jsonb_build_object('signal_type', 'client_flag', 'signal_class', 'human', 'rule_id', null, 'rule_version', null,
                                         'reported_by_user_id', tests.lab_admin(:'lab_a'), 'details', '{}'::jsonb)) as s_client \gset
select throws_like(format($$ update quality.authenticity_signals set strength = 'strong' where id = %L $$, :'s_process'),
                   'QUALITY.SIGNAL_IMMUTABLE%', 'quality.authenticity_signals.facts_immutable');
select throws_like($$ select pg_temp.signal('{"status":"suppressed"}') $$, '%ck_authenticity_signals__suppressed%',
                   'quality.authenticity_signals.suppression_states_its_reason (A-15 project policy)');

-- ---------------------------------------------------------------------------------------------------------
-- C16 / C4: a restriction proposal needs evidence standard AE-1; detector-only cannot propose (Q-INV-13)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.investigation() returns uuid language sql as $$
  insert into quality.authenticity_investigations (lab_org_id, subject_practitioner_id, project_id)
  values (current_setting('t.lab_a')::uuid, current_setting('t.subject')::uuid, gen_random_uuid()) returning id;
$$;
create function pg_temp.link(p_inv uuid, p_signal uuid) returns void language sql as $$
  update quality.authenticity_signals set status = 'linked', investigation_id = p_inv where id = p_signal;
$$;
grant execute on all functions in schema pg_temp to public;
insert into quality.quality_texts (text_sha256, lab_org_id, body)
values (quality.sha256_hex('Analysis: rationale length against focused minutes is an outlier twice; the Referee pin cites copied structure.'), :'lab_a',
        'Analysis: rationale length against focused minutes is an outlier twice; the Referee pin cites copied structure.');
\set analysis '''Analysis: rationale length against focused minutes is an outlier twice; the Referee pin cites copied structure.'''

select pg_temp.investigation() as inv_det \gset
select pg_temp.link(:'inv_det', :'s_detector');
update quality.authenticity_investigations set status = 'needs_corroboration' where id = :'inv_det';
select throws_like(format($$ update quality.authenticity_investigations set status = 'decided', outcome = 'restriction_proposed', decision_record_id = gen_random_uuid(), decided_at = now() where id = %L $$, :'inv_det'),
                   'QUALITY.DETECTOR_ONLY%', 'quality.c16.restriction_proposal_requires_evidence_standard: detector signals alone never propose a restriction');
select lives_ok(format($$ update quality.authenticity_investigations set status = 'decided', outcome = 'cleared', decision_record_id = gen_random_uuid(), decided_at = now() where id = %L $$, :'inv_det'),
                'quality.c16.restriction_proposal_requires_evidence_standard: a detector-only investigation may be cleared');
select throws_like(format($$ update quality.authenticity_investigations set outcome = 'coaching' where id = %L $$, :'inv_det'),
                   'QUALITY.INVESTIGATION_DECIDED%', 'quality.authenticity_investigations.finding_is_final');

select pg_temp.investigation() as inv \gset
select pg_temp.link(:'inv', :'s_process');
update quality.authenticity_investigations set status = 'awaiting_account', account_requested_at = now() where id = :'inv';
update quality.authenticity_investigations set status = 'analysis', account_received_at = now() where id = :'inv';
create function pg_temp.propose(p_inv uuid, p_count int, p_analysis boolean, p_evidence boolean, p_policy boolean) returns void language plpgsql as $$
begin
  update quality.authenticity_investigations
     set status = 'decided', outcome = 'restriction_proposed', decision_record_id = gen_random_uuid(), decided_at = now(),
         independent_signal_count = p_count, has_non_detector_signal = true,
         analysis_sha256 = case when p_analysis then quality.sha256_hex(current_setting('t.analysis')) end,
         analyst_user_id = case when p_analysis then current_setting('t.tsi')::uuid end,
         evidence_item_ids = case when p_evidence then array[gen_random_uuid()] else '{}' end,
         ai_use_policy_ref = case when p_policy then 'project-ai-policy@v2' end
   where id = p_inv;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.analysis', :analysis, true), set_config('t.tsi', :'tsi', true);
select throws_like(format($$ select pg_temp.propose(%L, 2, true, true, true) $$, :'inv'), 'QUALITY.EVIDENCE_STANDARD_NOT_MET%',
                   'quality.c16.restriction_proposal_requires_evidence_standard: two independent signal types must actually be linked');
select pg_temp.link(:'inv', :'s_human');
select throws_like(format($$ select pg_temp.propose(%L, 2, false, true, true) $$, :'inv'), '%ck_authenticity_investigations__evidence_standard%',
                   'quality.c16.restriction_proposal_requires_evidence_standard: a written analysis by a qualified human is required');
select throws_like(format($$ select pg_temp.propose(%L, 2, true, false, true) $$, :'inv'), '%ck_authenticity_investigations__evidence_standard%',
                   'quality.c16.restriction_proposal_requires_evidence_standard: evidence attached through 18 is required');
select throws_like(format($$ select pg_temp.propose(%L, 2, true, true, false) $$, :'inv'), '%ck_authenticity_investigations__evidence_standard%',
                   'quality.c16.restriction_proposal_requires_evidence_standard: the AI-use policy version is cited');
select throws_like(format($$ select pg_temp.propose(%L, 1, true, true, true) $$, :'inv'), '%ck_authenticity_investigations__evidence_standard%',
                   'quality.c16.restriction_proposal_requires_evidence_standard: two independent signals are recorded');
select lives_ok(format($$ select pg_temp.propose(%L, 2, true, true, true) $$, :'inv'),
                'quality.c16.restriction_proposal_requires_evidence_standard: AE-1 met — the proposal goes to 25 and 18 decides (C4)');
select pg_temp.investigation() as inv3 \gset
select throws_like(format($$ update quality.authenticity_investigations set account_request_waived = true where id = %L $$, :'inv3'),
                   '%ck_authenticity_investigations__waiver%', 'quality.authenticity_investigations.waiver_needs_legal_approver');

-- C4 (database part): no function of this schema or its helpers writes another module's state; the module
-- cannot restrict, open an account review or change a level.
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p
   where (p.pronamespace = 'quality'::regnamespace
          or (p.pronamespace = 'app'::regnamespace and p.prosrc ~ 'quality\.'))
     and (p.prosrc ~ '\m(standing|record|pay)\.[a-z_]' or p.prosrc ~* '(impose_restriction|open_account_review|level_assignment)')
$$, 'quality.c4.module_never_restricts: no quality function references Standing, Record or Pay');
select is_empty($$
  select c.oid::regclass::text || ' ' || priv from pg_class c cross join unnest(array['INSERT','UPDATE','DELETE']) priv
   where c.relnamespace in ('standing'::regnamespace, 'record'::regnamespace, 'pay'::regnamespace) and c.relkind = 'r'
     and has_table_privilege('writer_quality', c.oid, priv)
$$, 'quality.c4.module_never_restricts: the quality writer holds no write privilege on Standing, Record or Pay tables');

select tests.act_as_staff(:'tsi');
select is((select count(*)::int from quality.authenticity_signals), 4, 'quality.rls.authenticity_signals_staff_with_authenticity_read');
select is((select count(*)::int from quality.authenticity_investigations), 3, 'quality.rls.authenticity_investigations_staff_reads');
select is((select count(*)::int from quality.quality_texts), 1, 'quality.rls.quality_texts_analysis_readable_by_authenticity_staff');
select tests.act_as_staff(:'support');
select is((select count(*)::int from quality.authenticity_investigations), 0, 'quality.rls.authenticity_investigations_other_staff_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select array_agg(signal_type) from quality.authenticity_signals), array['client_flag'],
          'quality.rls.authenticity_signals_lab_sees_its_own_flags_only');
select is((select count(*)::int from quality.authenticity_investigations), 0, 'quality.rls.authenticity_investigations_lab_denied');
select tests.act_as_practitioner(:'subject');
select is((select count(*)::int from quality.authenticity_signals), 0, 'quality.rls.authenticity_signals_subject_denied (disclosure per D-04, through 22)');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('quality.authenticity_investigations', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- Referee qualifications, assignments and calibration flags (A-12, §4.12)
-- ---------------------------------------------------------------------------------------------------------
insert into quality.referee_qualifications (id, practitioner_id, field_id, level_source, basis)
values ('01920000-0000-7000-8000-0000000ad001', :'referee', :'fld', 'standards_author', '{"credential_ids":[]}');
select throws_like($$ update quality.referee_qualifications set status = 'active' where id = '01920000-0000-7000-8000-0000000ad001' $$,
                   '%ck_referee_qualifications__qualified%', 'quality.referee_qualifications.qualify_is_a_decision (DR REFEREE/qualify)');
update quality.referee_qualifications set status = 'active', qualified_at = now(), decision_record_id = gen_random_uuid() where id = '01920000-0000-7000-8000-0000000ad001';
insert into quality.referee_qualifications (id, practitioner_id, field_id, level_source, basis)
values ('01920000-0000-7000-8000-0000000ad002', :'referee2', :'fld', 'referee', '{}');
select throws_like($$ insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis)
                      values ((select practitioner_id from quality.referee_qualifications where id = '01920000-0000-7000-8000-0000000ad001'), '01920000-0000-7000-8000-00000000f001', 'referee', '{}') $$,
                   '%uq_referee_qualifications__live%', 'quality.referee_qualifications.one_live_per_field');
create function pg_temp.assignment(p_rfq uuid, p_prc uuid, p_field uuid, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb;
begin
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', current_setting('t.lab_a'), 'project_id', '01920000-0000-7000-8000-00000000d001',
         'referee_qualification_id', p_rfq, 'practitioner_id', p_prc, 'field_id', p_field, 'is_adjacent_field', false,
         'approved_by_user_id', current_setting('t.qa'), 'status', 'active', 'started_at', now(),
         'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into quality.referee_assignments select * from jsonb_populate_record(null::quality.referee_assignments, v);
  return (v ->> 'id')::uuid;
end $$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.qa', :'qa', true);
select throws_like(format($$ select pg_temp.assignment('01920000-0000-7000-8000-0000000ad001', %L, %L) $$, :'referee', :'fld2'),
                   'QUALITY.FIELD_MISMATCH%', 'quality.c10.referee_must_be_field_qualified: assignments are field-locked (A-12)');
select throws_like(format($$ select pg_temp.assignment('01920000-0000-7000-8000-0000000ad001', %L, %L, '{"is_adjacent_field":true}') $$, :'referee', :'fld2'),
                   '%ck_referee_assignments__adjacent%', 'quality.referee_assignments.adjacent_needs_reason_and_dr');
select lives_ok(format($$ select pg_temp.assignment('01920000-0000-7000-8000-0000000ad001', %L, %L, jsonb_build_object('is_adjacent_field', true,
                          'adjacent_reason', 'No cardiology Referee is free this week; internal medicine is adjacent.', 'decision_record_id', gen_random_uuid())) $$, :'referee', :'fld2'),
                'quality.referee_assignments.adjacent_with_qa_reason_and_dr');
select throws_like(format($$ select pg_temp.assignment('01920000-0000-7000-8000-0000000ad002', %L, %L) $$, :'referee2', :'fld'),
                   'QUALITY.REFEREE_NOT_QUALIFIED%', 'quality.c10.referee_must_be_field_qualified: a proposed qualification is not assigned');
insert into quality.referee_calibration_flags (referee_qualification_id, practitioner_id, flag_kind, metric_value_bps, n, window_start, window_end, rule_version)
values ('01920000-0000-7000-8000-0000000ad001', :'referee', 'reversal_burst', null, 3, now() - interval '7 days', now(), 'RF-1');
select * from tests.assert_append_only('quality.referee_calibration_flags');
select tests.act_as_practitioner(:'referee');
select is((select count(*)::int from quality.referee_calibration_flags), 1, 'quality.rls.referee_calibration_flags_owner_reads (a signal, never a sanction)');
select is((select count(*)::int from quality.referee_assignments), 1, 'quality.rls.referee_assignments_owner_reads');
select is(app.is_standards_author_in_field(:'fld'), true, 'quality.helpers.is_standards_author_in_field');
select tests.act_as_practitioner(:'referee2');
select is((select count(*)::int from quality.referee_calibration_flags), 0, 'quality.rls.referee_calibration_flags_other_practitioner_denied');
select is(app.is_referee_for(:'fld'), false, 'quality.helpers.is_referee_for: a proposed qualification grants nothing');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('quality.referee_assignments', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- Lab issues routed through Referees (L-14, C20): the lab sees roles and lab-visible messages only
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($$ insert into quality.lab_issues (lab_org_id, project_id, category, title, description, owner_kind, raised_by_user_id)
                             values (%L, %L, 'systematic_error', 'Rationales skip clause 2', 'Several rationales ignore clause 2.', 'referee', %L) $$,
                          :'lab_a', :'prj', tests.lab_admin(:'lab_a')),
                   '%ck_lab_issues__owner%', 'quality.c20.no_lab_command_targets_individual: a Referee-owned issue names its Referee, never the lab''s choice of practitioner');
select throws_like(format($$ insert into quality.lab_issues (lab_org_id, project_id, category, title, description, owner_kind, owner_practitioner_id, is_about_one_practitioner, raised_by_user_id)
                             values (%L, %L, 'item_level_error', 'One rater misread item', 'Pseudonym P-7Q2K misread item 42.', 'referee', %L, true, %L) $$,
                          :'lab_a', :'prj', :'referee', tests.lab_admin(:'lab_a')),
                   '%ck_lab_issues__routed%', 'quality.c20.no_lab_command_targets_individual: feedback about one practitioner is routed server-side from the pseudonym');
insert into quality.lab_issues (id, lab_org_id, project_id, category, title, description, owner_kind, owner_practitioner_id, raised_by_user_id, origin_module, origin_ref)
values ('01920000-0000-7000-8000-0000000ae001', :'lab_a', :'prj', 'systematic_error', 'Rationales skip clause 2', 'Several rationales ignore clause 2.',
        'referee', :'referee', tests.lab_admin(:'lab_a'), 'delivery', 'BT-7K2QMA');
insert into quality.lab_issue_items (lab_org_id, lab_issue_id, item_id) values (:'lab_a', '01920000-0000-7000-8000-0000000ae001', gen_random_uuid());
insert into quality.quality_texts (text_sha256, lab_org_id, body) values
  (quality.sha256_hex('We are looking at the affected items now.'), :'lab_a', 'We are looking at the affected items now.'),
  (quality.sha256_hex('Internal: the author is P-7Q2K; coach through a review issue.'), :'lab_a', 'Internal: the author is P-7Q2K; coach through a review issue.');
insert into quality.lab_issue_messages (lab_org_id, lab_issue_id, author_kind, author_user_id, visibility, body_sha256) values
  (:'lab_a', '01920000-0000-7000-8000-0000000ae001', 'referee', tests.practitioner_user(:'referee'), 'lab_and_staff', quality.sha256_hex('We are looking at the affected items now.')),
  (:'lab_a', '01920000-0000-7000-8000-0000000ae001', 'referee', tests.practitioner_user(:'referee'), 'internal', quality.sha256_hex('Internal: the author is P-7Q2K; coach through a review issue.'));
select throws_like(format($$ insert into quality.lab_issue_messages (lab_org_id, lab_issue_id, author_kind, author_user_id, visibility, body_sha256)
                             values (%L, '01920000-0000-7000-8000-0000000ae001', 'lab_member', %L, 'internal', %L) $$,
                          :'lab_a', tests.lab_admin(:'lab_a'), quality.sha256_hex('We are looking at the affected items now.')),
                   '%ck_lab_issue_messages__lab_visible%', 'quality.lab_issue_messages.lab_messages_are_lab_visible');
select * from tests.assert_append_only('quality.lab_issue_messages');
select * from tests.assert_append_only('quality.lab_issue_items');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from quality.lab_issue_messages), 1, 'quality.rls.lab_issue_messages_lab_reads_lab_visible_only');
select is((select count(*)::int from quality.quality_texts), 1, 'quality.rls.quality_texts_lab_never_reads_internal_messages');
select tests.act_as_practitioner(:'referee');
select is((select count(*)::int from quality.lab_issue_messages), 2, 'quality.rls.lab_issue_messages_owner_reads_all');
select is((select count(*)::int from quality.lab_issue_items), 1, 'quality.rls.lab_issue_items_owner_reads');
select tests.act_as_practitioner(:'referee2');
select is((select count(*)::int from quality.lab_issues), 0, 'quality.rls.lab_issues_other_practitioner_denied');
select tests.reset_actor();
select throws_like($$ update quality.lab_issues set status = 'resolved', resolved_at = now(), resolution_type = 'items_reworked' where id = '01920000-0000-7000-8000-0000000ae001' $$,
                   '%ck_lab_issues__items_reworked%', 'quality.lab_issues.items_reworked_states_a_count');
select lives_ok($$ update quality.lab_issues set status = 'resolved', resolved_at = now(), resolution_type = 'items_reworked', reworked_item_count = 7 where id = '01920000-0000-7000-8000-0000000ae001' $$,
                'quality.lab_issues.resolve');
select lives_ok($$ update quality.lab_issues set status = 'in_progress' where id = '01920000-0000-7000-8000-0000000ae001' $$, 'quality.lab_issues.reopen');
select * from tests.assert_cross_tenant_denied('quality.lab_issues', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('quality.lab_issue_messages', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- v2: ablation pre-registration before any result (L-23, M-44); model-error findings (L-24)
-- ---------------------------------------------------------------------------------------------------------
insert into quality.ablation_studies (id, lab_org_id, project_id, title, base_model, conditions, eval_sets, requested_by_user_id)
values ('01920000-0000-7000-8000-0000000af001', :'lab_a', :'prj', 'Expert preferences ablation', 'base-model-x', '["with","without"]', '["eval-a"]', tests.lab_admin(:'lab_a'));
select throws_like(format($$ insert into quality.ablation_results (lab_org_id, ablation_study_id, eval_set_key, condition_key, delta_value, ci_method, n_items)
                             values (%L, '01920000-0000-7000-8000-0000000af001', 'eval-a', 'with', 0.04, 'none', 500) $$, :'lab_a'),
                   'QUALITY.NOT_PRE_REGISTERED%', 'quality.ablation_results.only_after_pre_registration');
update quality.ablation_studies set status = 'pre_registered', pre_registration_sha256 = repeat('9', 64), pre_registered_at = now() - interval '1 day'
 where id = '01920000-0000-7000-8000-0000000af001';
select throws_like($$ update quality.ablation_studies set eval_sets = '["eval-b"]' where id = '01920000-0000-7000-8000-0000000af001' $$,
                   'QUALITY.PRE_REGISTRATION_FROZEN%', 'quality.ablation_studies.pre_registration_frozen');
update quality.ablation_studies set status = 'training' where id = '01920000-0000-7000-8000-0000000af001';
update quality.ablation_studies set status = 'evaluating' where id = '01920000-0000-7000-8000-0000000af001';
insert into quality.ablation_results (lab_org_id, ablation_study_id, eval_set_key, condition_key, delta_value, ci_low, ci_high, ci_method, n_items)
values (:'lab_a', '01920000-0000-7000-8000-0000000af001', 'eval-a', 'with', 0.04, 0.01, 0.07, 'bootstrap_percentile', 500);
select * from tests.assert_append_only('quality.ablation_results');
insert into quality.model_error_findings (lab_org_id, project_id, failure_mode, field_id, n_items, model_agreement_bps, severity)
values (:'lab_a', :'prj', 'Confuses adult and paediatric dosing', :'fld', 40, 8200, 'high');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from quality.model_error_findings), 0, 'quality.rls.model_error_findings_lab_reads_published_only');
select is((select count(*)::int from quality.ablation_results), 1, 'quality.rls.ablation_results_lab_reads');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('quality.ablation_studies', :'lab_a', :'lab_b');

select * from finish();
rollback;
