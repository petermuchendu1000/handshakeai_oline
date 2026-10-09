-- record.level_definitions, level_criteria_versions, level_assignments, current_levels, level_progress and
-- promotion_applications (19 §2.2, §3.5, §3.9, §3.11, §6.2, §10.1 REC-8, REC-9, REC-11, REC-13; C18, C10, X13).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.make_staff(array['data_owner']) as stf_data \gset
select tests.make_staff(array['comms_editor']) as stf_comms \gset
select tests.practitioner_user(:'prc_2') as prc2_user \gset
\set field '''0192f2a0-0000-7000-8000-00000000f301'''

select is((select array_agg(level_code order by rank) from record.level_definitions),
          array['practitioner','senior_practitioner','referee','standards_author','panel_lead'], 'record.level_definitions.seeded_ladder (19 §2.2)');

-- ---------------------------------------------------------------------------------------------------------
-- Criteria versions: D-57 decision modes, pay-step reference only (REC-9), frozen once published
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('record');
insert into record.level_criteria_versions (id, level_code, version_no, decision_mode, decider_rule, criteria)
values ('0192f2a0-0000-7000-8000-00000000d101', 'senior_practitioner', 1, 'automatic', null, '[{"key":"accepted_briefs","threshold":50}]'),
       ('0192f2a0-0000-7000-8000-00000000d102', 'referee', 1, 'application', 'qa_lead_in_field', '[{"key":"agreement","threshold":7000}]');
select throws_like($$ insert into record.level_criteria_versions (level_code, version_no, decision_mode, criteria) values ('referee', 9, 'application', '[]') $$,
                   '%ck_level_criteria_versions__decider_required%', 'record.promotion_decider_field_qualified: application levels name a decider rule (C10)');
select throws_like($$ insert into record.level_criteria_versions (level_code, version_no, decision_mode, criteria) values ('senior_practitioner', 2, 'application', '[]') $$,
                   '%ck_level_criteria_versions__%', 'record.level_criteria_versions.automatic_only_senior_practitioner (D-57)');
select throws_like($$ update record.level_criteria_versions set pay_step_key = 'referee_step' where id = '0192f2a0-0000-7000-8000-00000000d102' $$,
                   '%ck_level_criteria_versions__pay_step%', 'record.level_pay_step_from_published_method: a step key always names 17''s published method version');
select is_empty($$ select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'record' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
                      and (a.attname ~ '(_minor|amount|currency|rate_)' ) and a.attname <> 'pay_rate_method_version_id' $$,
                'record.level_pay_step_from_published_method: the Record stores no pay amount, rate or currency (REC-9)');
update record.level_criteria_versions set status = 'published', effective_from = now(), published_dr_id = gen_random_uuid(),
       pay_rate_method_version_id = gen_random_uuid(), pay_step_key = 'referee'
 where id = '0192f2a0-0000-7000-8000-00000000d102';
update record.level_criteria_versions set status = 'published', effective_from = now(), published_dr_id = gen_random_uuid()
 where id = '0192f2a0-0000-7000-8000-00000000d101';
select throws_like($$ update record.level_criteria_versions set criteria = '[]' where id = '0192f2a0-0000-7000-8000-00000000d102' $$,
                   'APPEND_ONLY_VIOLATION%', 'record.level_criteria_versions.immutable_once_published');
select throws_like($$ insert into record.level_criteria_versions (level_code, version_no, status, decision_mode, decider_rule, criteria, effective_from, published_dr_id)
                      values ('referee', 2, 'published', 'application', 'qa_lead_in_field', '[]', now(), gen_random_uuid()) $$,
                   '%uq_level_criteria_versions__one_published%', 'record.level_criteria_versions.one_published_per_level');

-- ---------------------------------------------------------------------------------------------------------
-- Level history (REC-8, X13, C18): append-only, one rank at a time, down only by a published appeal decision
-- ---------------------------------------------------------------------------------------------------------
insert into record.level_assignments (id, practitioner_id, field_id, level_code, direction, source, dr_id)
values ('0192f2a0-0000-7000-8000-00000000d201', :'prc_1', :field, 'practitioner', 'initial', 'panel_admission', gen_random_uuid());
select throws_like(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, criteria_version_id, dr_id)
                             values (%L, %L, 'referee', 'practitioner', 'promotion', 'criteria_automatic', '0192f2a0-0000-7000-8000-00000000d101', gen_random_uuid()) $$, :'prc_1', :field),
                   'RECORD.LEVEL_DIRECTION_INVALID%', 'record.level_assignments.one_rank_at_a_time');
insert into record.level_assignments (id, practitioner_id, field_id, level_code, previous_level_code, direction, source, criteria_version_id, dr_id)
values ('0192f2a0-0000-7000-8000-00000000d202', :'prc_1', :field, 'senior_practitioner', 'practitioner', 'promotion', 'criteria_automatic',
        '0192f2a0-0000-7000-8000-00000000d101', gen_random_uuid());
select throws_ilike(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, dr_id)
                             values (%L, %L, 'practitioner', 'senior_practitioner', 'demotion', 'promotion_decision', gen_random_uuid()) $$, :'prc_1', :field),
                   '%appeal%', 'record.level_lowered_only_via_appeal_effect: a demotion without an appeal decision is refused');
select throws_like(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, dr_id)
                             values (%L, %L, 'practitioner', 'senior_practitioner', 'demotion', 'appeal_decision', gen_random_uuid()) $$, :'prc_1', :field),
                   '%ck_level_assignments__appeal_authority%', 'record.level_lowered_only_via_appeal_effect: an appeal demotion names the authorising DR');
select throws_like(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, authorised_by_dr_id, dr_id)
                             values (%L, %L, 'referee', 'senior_practitioner', 'demotion', 'appeal_decision', gen_random_uuid(), gen_random_uuid()) $$, :'prc_1', :field),
                   'RECORD.LEVEL_LOWERED_ONLY_VIA_APPEAL%', 'record.level_lowered_only_via_appeal_effect: a demotion lowers the rank');
select throws_like(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, dr_id)
                             values (%L, %L, 'referee', 'practitioner', 'promotion', 'appeal_decision', gen_random_uuid()) $$, :'prc_1', :field),
                   '%', 'record.level_lowered_only_via_appeal_effect: the previous level must be the current one');
select lives_ok(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, authorised_by_dr_id, remedy_id, dr_id)
                          values (%L, %L, 'practitioner', 'senior_practitioner', 'demotion', 'appeal_decision', gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) $$, :'prc_1', :field),
                'record.level_lowered_only_via_appeal_effect: an appeal decision with its DR lowers one level');
select lives_ok(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, previous_level_code, direction, source, authorised_by_dr_id, dr_id)
                          values (%L, %L, 'senior_practitioner', 'practitioner', 'restoration', 'appeal_decision', gen_random_uuid(), gen_random_uuid()) $$, :'prc_1', :field),
                'record.level_lowered_only_via_appeal_effect: a restoration is authorised by an appeal decision');
select tests.reset_actor();
select * from tests.assert_append_only('record.level_assignments');
select pass('record.level_assignment_append_only: level history rejects update, delete and truncate for every role (above)');

insert into record.current_levels (practitioner_id, field_id, level_code, level_rank, level_assignment_id, since)
values (:'prc_1', :field, 'senior_practitioner', 2, '0192f2a0-0000-7000-8000-00000000d202', now());
insert into record.level_progress (practitioner_id, field_id, target_level_code, criteria_version_id, criteria_results, all_met, under_review_note)
values (:'prc_1', :field, 'referee', '0192f2a0-0000-7000-8000-00000000d102', '[]', false, 'challenge_open');

-- ---------------------------------------------------------------------------------------------------------
-- Promotion applications (REC-11, REC-13)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('record');
insert into record.promotion_applications (id, practitioner_id, field_id, target_level_code, criteria_version_id, criteria_snapshot)
values ('0192f2a0-0000-7000-8000-00000000d301', :'prc_1', :field, 'referee', '0192f2a0-0000-7000-8000-00000000d102', '[]');
select throws_like(format($$ insert into record.promotion_applications (practitioner_id, field_id, target_level_code, criteria_version_id, criteria_snapshot)
                             values (%L, %L, 'referee', '0192f2a0-0000-7000-8000-00000000d102', '[]') $$, :'prc_1', :field),
                   '%uq_promotion_applications__open%', 'record.one_open_application: one open application per practitioner, field and level');
select throws_like(format($$ update record.promotion_applications set status = 'decided', outcome = 'declined', decided_dr_id = gen_random_uuid(),
                             decided_at = now(), assigned_decider_user_id = %L where id = '0192f2a0-0000-7000-8000-00000000d301' $$, :'prc_2'),
                   '%ck_promotion_applications__decline_reasons%', 'record.promotion_decline_has_reasons_and_route: a decline carries reasons per criterion');
select throws_like($$ update record.promotion_applications set status = 'decided', outcome = 'declined',
                        decline_reasons = '[{"key":"agreement","what_would_meet":"7000 bps"}]' where id = '0192f2a0-0000-7000-8000-00000000d301' $$,
                   '%ck_promotion_applications__decided%', 'record.promotion_decline_has_reasons_and_route: a decision names its DR, decider and date');
update record.promotion_applications set status = 'under_review', assigned_decider_user_id = :'prc2_user'
 where id = '0192f2a0-0000-7000-8000-00000000d301';
update record.promotion_applications set status = 'decided', outcome = 'declined', decided_dr_id = gen_random_uuid(), decided_at = now(),
       decline_reasons = '[{"key":"agreement","value":6500,"threshold":7000,"what_would_meet":"7000 bps over 30 reviews"}]'
 where id = '0192f2a0-0000-7000-8000-00000000d301';
select lives_ok(format($$ insert into record.promotion_applications (practitioner_id, field_id, target_level_code, criteria_version_id, criteria_snapshot)
                          values (%L, %L, 'referee', '0192f2a0-0000-7000-8000-00000000d102', '[]') $$, :'prc_1', :field),
                'record.one_open_application: a new application is possible once the previous one is decided');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (19 §6.2): owner, decider, staff field scope; labs denied; writes through writer_record only
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('record.level_assignments'), 4, 'record.rls.level_assignments_owner_reads_own');
select is(tests.visible_count('record.current_levels') + tests.visible_count('record.level_progress'), 2, 'record.rls.level_projections_owner_reads_own');
select is(tests.visible_count('record.promotion_applications'), 2, 'record.rls.promotion_applications_owner_reads_own');
select throws_ok(format($$ insert into record.level_assignments (practitioner_id, field_id, level_code, direction, source, dr_id)
                           values (%L, gen_random_uuid(), 'panel_lead', 'initial', 'panel_admission', gen_random_uuid()) $$, :'prc_1'),
                 '42501', null, 'record.rls.level_assignments_no_self_service');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('record.promotion_applications'), 1, 'record.rls.promotion_applications_decider_reads_assigned');
select is(tests.visible_count('record.level_assignments'), 0, 'record.rls.level_assignments_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('record.level_assignments') + tests.visible_count('record.promotion_applications')
          + tests.visible_count('record.current_levels'), 0, 'record.rls.levels_lab_denied');
select is(tests.visible_count('record.level_definitions'), 5, 'record.rls.level_definitions_public_reads');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('record.level_assignments'), 4, 'record.rls.level_assignments_staff_with_grant_reads');
select is(tests.visible_count('record.promotion_applications'), 2, 'record.rls.promotion_applications_staff_with_grant_reads');
select tests.act_as_staff(:'stf_comms');
select is(tests.visible_count('record.level_assignments'), 0, 'record.rls.level_assignments_staff_without_grant_denied');
select tests.reset_actor();
select tests.make_staff(array['qa_lead'], null, array[gen_random_uuid()]) as stf_qa_other \gset
select tests.act_as_staff(:'stf_qa_other');
select is(tests.visible_count('record.level_assignments'), 0, 'record.rls.level_assignments_staff_field_scoped');
select tests.act_as_staff(:'stf_data');
select is(tests.visible_count('record.level_criteria_versions'), 2, 'record.rls.level_criteria_versions_staff_configure_reads');
select tests.act_as_anon();
select is(tests.visible_count('record.level_criteria_versions'), 2, 'record.rls.level_criteria_versions_public_reads_published');
select throws_ok($$ select * from record.level_assignments $$, '42501', null, 'record.rls.level_assignments_anon_denied');
select tests.act_as_system();
select ok((select count(*) from record.rv_levels) = 4 and (select count(*) from record.rv_promotions) = 2, 'record.rls.rv_levels_and_rv_promotions_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
