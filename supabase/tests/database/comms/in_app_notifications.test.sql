-- comms.in_app_notifications (22 §2.2, §3.3): E-55 items, owner-only, state machine.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['qa_lead']) as no_comms \gset
select tests.comms_message('pay.payout_failed', 'in_app', tests.practitioner_user(:'prc_1')) as msg \gset
select id as ntf from comms.in_app_notifications where message_id = :'msg' \gset

select is((select in_app_group from comms.in_app_notifications where id = :'ntf'), 'action_needed',
          'comms.in_app_notifications.action_needed_pinned: S-27.5 pins to Action needed');
select tests.act_as_writer('comms');
select throws_ok(format($$ update comms.in_app_notifications set status = 'read' where id = %L $$, :'ntf'), '23514', null,
                 'comms.in_app_notifications.read_needs_read_at');
select lives_ok(format($$ update comms.in_app_notifications set status = 'read', read_at = now() where id = %L $$, :'ntf'),
                'comms.in_app_notifications.transitions: unread -> read');
select lives_ok(format($$ update comms.in_app_notifications set status = 'resolved', resolved_at = now(), resolved_by_event_id = gen_random_uuid() where id = %L $$, :'ntf'),
                'comms.in_app_notifications.transitions: read -> resolved by the resolving event');
select throws_like(format($$ update comms.in_app_notifications set status = 'unread' where id = %L $$, :'ntf'),
                   'COMMS.NOTIFICATION_TRANSITION_INVALID%', 'comms.in_app_notifications.transitions: resolved is terminal');
select throws_like(format($$ update comms.in_app_notifications set in_app_group = 'other' where id = %L $$, :'ntf'),
                   'APPEND_ONLY_VIOLATION%', 'comms.in_app_notifications.identity_immutable');
select tests.reset_actor();
select throws_ok(format($$ insert into comms.in_app_notifications (message_id, recipient_user_id, audience_host, in_app_group, title, target_route, tone)
                           values (%L, gen_random_uuid(), 'app', 'pay', 'Duplicate', '/x', 'neutral') $$, :'msg'),
                 '23505', null, 'comms.in_app_notifications.one_per_message');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.in_app_notifications'), 1, 'comms.rls.in_app_notifications_owner_reads_own');
select throws_ok(format($$ update comms.in_app_notifications set status = 'read' where id = %L $$, :'ntf'), '42501', null,
                 'comms.rls.in_app_notifications_no_self_service_update (read and resolve go through commands)');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.in_app_notifications'), 0, 'comms.rls.in_app_notifications_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.in_app_notifications'), 1, 'comms.rls.in_app_notifications_staff_with_comms_read');
select tests.act_as_staff(:'no_comms');
select is(tests.visible_count('comms.in_app_notifications'), 0, 'comms.rls.in_app_notifications_staff_without_grant_denied');
select tests.reset_actor();

select * from finish();
rollback;
