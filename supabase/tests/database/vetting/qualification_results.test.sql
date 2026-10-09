-- vetting.qualification_results, qualification_result_criteria, qualification_brief_grades (12 §2.2, §3.3, §4.3, §4.7):
--   vetting.c8_decision_requires_human_actor (results: never `system`), vetting.band_override_requires_reason (VET-7),
--   vetting.c10_result_revision_only_from_challenge_or_appeal (VET-8), results against the pinned version (VET-6),
--   vetting.append_only_ledgers (VET-9), current views, reads by owner and field-scoped staff.
begin;
\ir _fixtures.psql
select plan(26);

select gen_random_uuid() as field \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['vetting_reviewer'], null, array[:'field']::uuid[]) as rev \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_qualification(:'field') as qav \gset
select tests.vetting_graded_attempt(:'prc', :'qav') as qat \gset
insert into vetting.qualification_brief_grades (attempt_id, brief_id, status, criterion_bands, referee_id)
values (:'qat', '00000000-0000-7000-8000-0000000000b1', 'graded', '{"accuracy": "meets"}', gen_random_uuid()) returning id as qgr1 \gset
insert into vetting.qualification_brief_grades (attempt_id, brief_id, status, criterion_bands, supersedes_id)
values (:'qat', '00000000-0000-7000-8000-0000000000b1', 'graded', '{"accuracy": "exceeds"}', :'qgr1');
insert into vetting.qualification_brief_grades (attempt_id, brief_id, status) values (:'qat', '00000000-0000-7000-8000-0000000000b2', 'excluded');
select throws_like(format($$ insert into vetting.qualification_brief_grades (attempt_id, brief_id, status) values (%L, gen_random_uuid(), 'graded') $$, :'qat'),
                   '%ck_qualification_brief_grades__criterion_bands%', 'vetting.qualification_brief_grades_graded_has_bands');
select is((select criterion_bands ->> 'accuracy' from vetting.current_brief_grades_v where attempt_id = :'qat' and brief_id = '00000000-0000-7000-8000-0000000000b1'),
          'exceeds', 'vetting.current_brief_grades_v_latest_per_brief');

-- C8: a result has a human decider and a DR; never `system`.
select throws_like(format($$ insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code,
                               proposed_band_code, threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by,
                               decided_by_role_label, decision_record_id, cause, challenge_deadline_on, issued_at)
                             values (%L, %L, %L, 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'system', gen_random_uuid(), 'Job',
                                     gen_random_uuid(), 'initial', current_date, now()) $$, :'qat', :'prc', :'qav'),
                   '%ck_qualification_results__no_system%', 'vetting.c8_decision_requires_human_actor (result by system rejected)');
select throws_like(format($$ insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code,
                               proposed_band_code, threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by,
                               decided_by_role_label, cause, challenge_deadline_on, issued_at)
                             values (%L, %L, %L, 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'referee', gen_random_uuid(), 'Referee',
                                     'initial', current_date, now()) $$, :'qat', :'prc', :'qav'),
                   '%decision_record_id%', 'vetting.c8_decision_requires_human_actor (result needs a DR)');
-- VET-7: band differs from the proposal only with a stored reason.
select throws_like(format($$ select tests.vetting_result(%L, 'exceeds', 'meets') $$, :'qat'),
                   '%ck_qualification_results__override_reason%', 'vetting.band_override_requires_reason');
-- VET-6: issued against the pinned version and practitioner.
select throws_like(format($$ insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code,
                               proposed_band_code, threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by,
                               decided_by_role_label, decision_record_id, cause, challenge_deadline_on, issued_at)
                             values (%L, %L, %L, 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'staff', gen_random_uuid(), 'Staff',
                                     gen_random_uuid(), 'initial', current_date, now()) $$, :'qat', :'other_prc', :'qav'),
                   '%VETTING.ATTEMPT_VERSION_PINNED%', 'vetting.rule_lock_attempt_pinned_version (result for the attempt''s practitioner and version)');
select tests.vetting_result(:'qat', 'exceeds', 'meets', tests.vetting_text(:'prc', 'band_override_reason', 'Two briefs exceed on every criterion.')) as qrs \gset
insert into vetting.qualification_result_criteria (result_id, criterion_key, band_code, reason_sha256)
values (:'qrs', 'accuracy', 'exceeds', tests.vetting_text(:'prc', 'criterion_reason', 'Every claim cited the clause.'));
select throws_like(format($$ insert into vetting.qualification_result_criteria (result_id, criterion_key, band_code, reason_sha256) values (%L, 'accuracy', 'meets', repeat('6', 64)) $$, :'qrs'),
                   '%uq_qualification_result_criteria__result_id__criterion_key%', 'vetting.qualification_result_criteria_one_per_criterion');

-- VET-8 (C10): revisions only from a challenge or appeal, supersede exactly one result of the same attempt.
select throws_like(format($$ insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code,
                               proposed_band_code, threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by,
                               decided_by_role_label, decision_record_id, cause, challenge_deadline_on, issued_at)
                             values (%L, %L, %L, 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'referee', gen_random_uuid(), 'Referee',
                                     gen_random_uuid(), 'challenge_outcome', current_date, now()) $$, :'qat', :'prc', :'qav'),
                   '%ck_qualification_results__revision_has_cause%', 'vetting.c10_result_revision_only_from_challenge_or_appeal (revision names its result)');
select throws_like(format($$ insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code,
                               proposed_band_code, threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by,
                               decided_by_role_label, decision_record_id, cause, supersedes_result_id, challenge_deadline_on, issued_at)
                             values (%L, %L, %L, 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'staff', gen_random_uuid(), 'Staff',
                                     gen_random_uuid(), 'initial', %L, current_date, now()) $$, :'qat', :'prc', :'qav', :'qrs'),
                   '%ck_qualification_results__initial_supersedes_nothing%', 'vetting.c10_result_revision_only_from_challenge_or_appeal (no revision without a challenge or appeal)');
insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code, proposed_band_code,
  threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by, decided_by_role_label,
  decision_record_id, cause, supersedes_result_id, challenge_deadline_on, issued_at)
values (:'qat', :'prc', :'qav', 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'referee', gen_random_uuid(),
        'Second Referee', gen_random_uuid(), 'challenge_outcome', :'qrs', current_date + 14, now()) returning id as qrs2 \gset
select throws_like(format($$ insert into vetting.qualification_results (attempt_id, practitioner_id, qualification_version_id, outcome, band_code,
                               proposed_band_code, threshold_band_code, band_scheme_version, summary_sha256, is_partially_graded, decided_by_kind, decided_by,
                               decided_by_role_label, decision_record_id, cause, supersedes_result_id, challenge_deadline_on, issued_at)
                             values (%L, %L, %L, 'qualified', 'meets', 'meets', 'meets', 1, repeat('5', 64), false, 'staff', gen_random_uuid(), 'Staff',
                                     gen_random_uuid(), 'appeal_outcome', %L, current_date, now()) $$, :'qat', :'prc', :'qav', :'qrs'),
                   '%uq_qualification_results__supersedes_result_id%', 'vetting.c10_result_revision_only_from_challenge_or_appeal (supersedes exactly one)');
select is((select id from vetting.current_results_v where attempt_id = :'qat'), :'qrs2'::uuid, 'vetting.current_results_v_latest_revision');

-- Reads.
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('vetting.qualification_results'), 2, 'vetting.rls.qualification_results_owner_reads');
select is(tests.visible_count('vetting.qualification_result_criteria'), 1, 'vetting.rls.qualification_result_criteria_owner_reads');
select is(tests.visible_count('vetting.qualification_brief_grades'), 3, 'vetting.rls.qualification_brief_grades_owner_reads');
select tests.act_as_practitioner(:'other_prc');
select is(tests.visible_count('vetting.qualification_results') + tests.visible_count('vetting.qualification_brief_grades'), 0,
          'vetting.rls.qualification_results_other_practitioner_denied');
select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.qualification_results'), 2, 'vetting.rls.qualification_results_staff_in_field_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.qualification_results') + tests.visible_count('vetting.qualification_result_criteria'), 0,
          'vetting.rls.qualification_results_lab_denied');
select tests.reset_actor();

-- VET-9: never updated or deleted, by any role.
select tests.assert_append_only('vetting.qualification_results');
select tests.assert_append_only('vetting.qualification_result_criteria');
select tests.assert_append_only('vetting.qualification_brief_grades');

select * from finish();
rollback;
