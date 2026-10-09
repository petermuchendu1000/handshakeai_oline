-- comms.inbound_messages (22 §2.2, §4.8): parsed inbound mail, status set once, retention-deletable.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['comms_editor']) as editor \gset

insert into comms.reply_routes (route_kind, static_address, target_type, spam_score_threshold)
values ('static_inbound', 'support@in.pantheonsai.com', 'support_inbox', 5) returning id as route \gset
insert into comms.inbound_messages (webhook_inbox_id, reply_route_id, thread_key, from_address_sha256, text_body, status, received_at)
values (gen_random_uuid(), :'route', repeat('d', 64), repeat('e', 64), 'CANARY inbound text', 'routed', now());
select throws_ok($$ insert into comms.inbound_messages (webhook_inbox_id, from_address_sha256, text_body, status, received_at)
                    values (gen_random_uuid(), repeat('e', 64), 'x', 'rejected', now()) $$,
                 '23514', null, 'comms.inbound_messages.rejection_has_a_reason');
select lives_ok($$ insert into comms.inbound_messages (webhook_inbox_id, from_address_sha256, text_body, status, reject_reason, received_at)
                   values (gen_random_uuid(), repeat('e', 64), 'x', 'rejected', 'sender_mismatch', now()) $$,
                'comms.inbound_messages.sender_mismatch_rejected (22 §10.2)');
select throws_ok($$ insert into comms.inbound_messages (webhook_inbox_id, reply_route_id, from_address_sha256, text_body, status, received_at)
                    select webhook_inbox_id, reply_route_id, repeat('e', 64), 'x', 'routed', now() from comms.inbound_messages
                     where status = 'routed' $$,
                 '23505', null, 'comms.receive_inbound: one row per webhook inbox entry');

select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.inbound_messages'), 2, 'comms.rls.inbound_messages_staff_with_support_read');
select tests.act_as_staff(:'editor');
select is(tests.visible_count('comms.inbound_messages'), 0, 'comms.rls.inbound_messages_staff_without_support_read_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.inbound_messages'), 0, 'comms.rls.inbound_messages_practitioner_denied');
select tests.reset_actor();
select * from tests.assert_append_only('comms.inbound_messages');

select * from finish();
rollback;
