-- vetting.vetting_decisions and vetting.vetting_decision_drafts (12 §2.2, §3.4, §6.2):
--   vetting.c8_decision_requires_human_actor, vetting.c8_decline_has_reason_band_and_change, vetting.c4_decline_has_review_route
--   (VET-1, VET-2), vetting.d47_second_reviewer_distinct (VET-13), vetting.ap4_rule_drafts_only (VET-12),
--   vetting.d40_decider_role_only (VET-17), vetting.append_only_ledgers (VET-9), reads by owner (through my_decisions_v)
--   and field-scoped staff.
begin;
\ir _fixtures.psql
select plan(25);

select gen_random_uuid() as field \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['vetting_reviewer'], null, array[:'field']::uuid[]) as rev \gset
select tests.make_staff(array['vetting_reviewer'], null, array[gen_random_uuid()]) as rev_other \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_application(:'prc', :'field') as apn \gset
select tests.vetting_complete(:'apn');
select tests.vetting_text(:'prc', 'decision_reasoning', 'Reason one. Reason two.') as reasoning \gset

create function pg_temp.decision_sql(p_outcome text, p_route text, p_change text, p_deadline date, p_decided_by text, p_second text,
                                     p_dr text default 'gen_random_uuid()', p_capacity text default 'null', p_draft text default 'gen_random_uuid()')
returns text language sql as $$
  select format($q$ insert into vetting.vetting_decisions (application_id, practitioner_id, field_id, outcome, reason_code, reasoning_sha256,
                      what_would_change_sha256, capacity_snapshot, decided_by, decided_by_role_label, second_approver_id, decision_record_id, draft_id,
                      review_route, review_deadline_on, cause, issued_at)
                    select a.id, a.practitioner_id, a.field_id, %L, 'APP/canary', %L, %s, %s::jsonb, %s, 'Vetting reviewer', %s, %s, %s, %L, %L, 'initial', now()
                      from vetting.applications a where a.id = %L $q$,
                p_outcome, current_setting('t.reasoning'), coalesce(quote_literal(p_change), 'null'), p_capacity, p_decided_by,
                coalesce(p_second, 'null'), p_dr, p_draft, p_route, p_deadline, current_setting('t.apn'));
$$;
select set_config('t.reasoning', :'reasoning', true), set_config('t.apn', :'apn', true);

-- C8: a human decider and a DR on every decision.
select throws_like(pg_temp.decision_sql('need_info', 'none', null, null, 'null', null), '%decided_by%', 'vetting.c8_decision_requires_human_actor');
select throws_like(pg_temp.decision_sql('need_info', 'none', null, null, 'gen_random_uuid()', null, 'null'), '%decision_record_id%',
                   'vetting.c8_decision_requires_human_actor (DR required)');
-- C8, C4: a decline carries what would change, the appeal route and its deadline; a waitlist carries what would change and the route.
select throws_like(pg_temp.decision_sql('decline', 'appeal', null, current_date + 30, 'gen_random_uuid()', null),
                   '%ck_vetting_decisions__decline_route%', 'vetting.c8_decline_has_reason_band_and_change');
select throws_like(pg_temp.decision_sql('decline', 'none', repeat('7', 64), current_date + 30, 'gen_random_uuid()', null),
                   '%ck_vetting_decisions__decline_route%', 'vetting.c4_decline_has_review_route');
select throws_like(pg_temp.decision_sql('decline', 'appeal', repeat('7', 64), null, 'gen_random_uuid()', null),
                   '%ck_vetting_decisions__decline_route%', 'vetting.c4_decline_has_review_route (deadline)');
select throws_like(pg_temp.decision_sql('waitlist', 'appeal', null, current_date + 30, 'gen_random_uuid()', null),
                   '%ck_vetting_decisions__waitlist_change%', 'vetting.c8_decline_has_reason_band_and_change (waitlist)');
select throws_like(format($$ insert into vetting.vetting_decisions (application_id, practitioner_id, field_id, outcome, reason_code, reasoning_sha256,
                               qualification_result_id, decided_by, decided_by_role_label, decision_record_id, review_route, cause, issued_at)
                             values (%L, %L, %L, 'need_info', 'APP/request_info', %L, %L, gen_random_uuid(), 'Vetting reviewer', gen_random_uuid(), 'none', 'initial', now()) $$,
                          :'apn', :'prc', :'field', :'reasoning',
                          tests.vetting_result(tests.vetting_graded_attempt(:'prc', tests.vetting_qualification(:'field'), :'apn'))),
                   '%ck_vetting_decisions__band%', 'vetting.c8_decline_has_reason_band_and_change (band copied when a result exists)');
select throws_like(pg_temp.decision_sql('admit', 'none', null, null, 'gen_random_uuid()', null), '%ck_vetting_decisions__capacity%',
                   'vetting.c7_admit_records_capacity_snapshot');
-- VET-13: second approver differs from the decider.
select throws_like(pg_temp.decision_sql('need_info', 'none', null, null, quote_literal(:'rev'), quote_literal(:'rev')),
                   '%ck_vetting_decisions__second_approver%', 'vetting.d47_second_reviewer_distinct');
select throws_like(format($$ insert into vetting.vetting_decision_drafts (application_id, origin, outcome, requires_second_review, prepared_by, second_reviewer_id)
                             values (%L, 'reviewer', 'decline', true, %L, %L) $$, :'apn', :'rev', :'rev'),
                   '%ck_vetting_decision_drafts__second_reviewer%', 'vetting.d47_second_reviewer_distinct (draft)');
select throws_like(pg_temp.decision_sql('decline', 'appeal', repeat('7', 64), current_date + 30, 'gen_random_uuid()', null, 'gen_random_uuid()', 'null', 'null'),
                   '%ck_vetting_decisions__draft%', 'vetting.vetting_decisions_issued_from_a_draft');

-- VET-12 (AP4): a rule draft has no preparer and cannot be issued or sent for second review until a human adopts it.
insert into vetting.vetting_decision_drafts (application_id, origin, rule_version, outcome, reason_code, reasoning, what_would_change, requires_second_review)
values (:'apn', 'capacity_rule', 'capacity_v1', 'waitlist', 'APP/panel_capacity', 'The panel is full. You meet the threshold.', 'The panel reopens.', false)
returning id as rule_draft \gset
select throws_like(format($$ update vetting.vetting_decision_drafts set status = 'awaiting_second_review' where id = %L $$, :'rule_draft'),
                   '%ck_vetting_decision_drafts__human_preparer%', 'vetting.ap4_rule_drafts_only');
select throws_like(format($$ insert into vetting.vetting_decision_drafts (application_id, origin, outcome, requires_second_review) values (%L, 'reviewer', 'admit', false) $$, :'apn'),
                   '%', 'vetting.ap4_rule_drafts_only (one open draft per application)');
select throws_like(format($$ insert into vetting.vetting_decision_drafts (application_id, origin, outcome, requires_second_review) values (%L, 'eligibility_rule', 'decline', false) $$,
                          tests.vetting_application(:'other_prc', :'field')),
                   '%ck_vetting_decision_drafts__rule_version%', 'vetting.ap4_rule_drafts_only (rule drafts carry the rule version)');
update vetting.vetting_decision_drafts set status = 'superseded' where id = :'rule_draft';

select tests.vetting_decide(:'apn', 'decline', :'rev') as vdc \gset
-- D-40: the practitioner's view names a role, never a person.
select is((select count(*)::int from information_schema.columns where table_schema = 'vetting' and table_name = 'my_decisions_v'
            and column_name in ('decided_by','second_approver_id','practitioner_id')), 0, 'vetting.d40_decider_role_only');
select tests.act_as_practitioner(:'prc');
select is((select decided_by_role_label from vetting.my_decisions_v where id = :'vdc'), 'Vetting reviewer, Internal Medicine', 'vetting.d40_decider_role_only (role label)');
select is(tests.visible_count('vetting.vetting_decision_drafts'), 0, 'vetting.rls.vetting_decision_drafts_practitioner_denied');
select tests.act_as_practitioner(:'other_prc');
select is((select count(*)::int from vetting.my_decisions_v), 0, 'vetting.rls.vetting_decisions_other_practitioner_denied');
select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.vetting_decisions'), 1, 'vetting.rls.vetting_decisions_staff_in_field_reads');
select is(tests.visible_count('vetting.vetting_decision_drafts'), 2, 'vetting.rls.vetting_decision_drafts_staff_reads');
select tests.act_as_staff(:'rev_other');
select is(tests.visible_count('vetting.vetting_decisions'), 0, 'vetting.rls.vetting_decisions_staff_out_of_field_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.vetting_decisions') + tests.visible_count('vetting.vetting_decision_drafts'), 0, 'vetting.rls.vetting_decisions_lab_denied');
select tests.reset_actor();
select tests.assert_append_only('vetting.vetting_decisions');

select * from finish();
rollback;
