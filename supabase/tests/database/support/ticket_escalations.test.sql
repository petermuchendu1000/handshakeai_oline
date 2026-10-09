-- support.ticket_escalations (24 §2.2, §3.3, §4.5): append-only hand-offs; Support routes, the target decides.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.support_ticket('briefs_workspace', tests.practitioner_user(:'prc_1'), :'prc_1') as t1 \gset
select tests.support_ticket('lab_quality', tests.lab_admin(:'lab_a'), null, :'lab_a', 'p2') as t_lab \gset

insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, requester_label_key, is_requester_visible, actor_kind)
values (:'t1', 'ts_signal', 'ops', 'handed_off', 'E-54.escalation.passed_on', false, 'staff') returning id as e1 \gset
insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, requester_label_key, actor_kind)
values (:'t1', 'pay_query', 'pay', 'handed_off', 'E-54.escalation.pay_query', 'staff');
insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, requester_label_key, actor_kind)
values (:'t_lab', 'lab_issue', 'quality', 'handed_off', 'L-25.escalation.referee_team', 'staff');

select throws_like(format($$ insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, requester_label_key, is_requester_visible, actor_kind)
                             values (%L, 'ts_signal', 'ops', 'handed_off', 'x', false, 'staff') $$, :'t_lab'),
                   'SUPPORT.ESCALATION_TARGET_NOT_ALLOWED%', 'support.no_lab_practitioner_shared_thread: T&S hand-offs only from practitioner tickets');
select throws_ok(format($$ insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, requester_label_key, actor_kind)
                           values (%L, 'ts_signal', 'ops', 'handed_off', 'x', 'staff') $$, :'t1'),
                 '23514', null, 'support.ticket_escalations.ts_signal_staff_only');
select throws_ok(format($$ insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, requester_label_key, actor_kind)
                           values (%L, 'pay_query', 'pay', 'linked', 'x', 'system') $$, :'t1'),
                 '23514', null, 'support.ticket_escalations.state_changes_supersede_a_hand_off');
select lives_ok(format($$ insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, result_ref, requester_label_key,
                            is_requester_visible, supersedes_id, actor_kind)
                          values (%L, 'ts_signal', 'ops', 'linked', 'tss_fixture', 'E-54.escalation.passed_on', false, %L, 'system') $$, :'t1', :'e1'),
                'support.on_escalation_result: the echoed origin links the result (35 R-162)');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.ticket_escalations'), 1, 'support.rls.ticket_escalations_requester_sees_routed_line_not_the_signal');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.ticket_escalations'), 0, 'support.rls.ticket_escalations_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.ticket_escalations'), 4, 'support.rls.ticket_escalations_staff_reads_all');
select tests.reset_actor();
select * from tests.assert_append_only('support.ticket_escalations');
select * from tests.assert_cross_tenant_denied('support.ticket_escalations', :'lab_a', :'lab_b');

select * from finish();
rollback;
