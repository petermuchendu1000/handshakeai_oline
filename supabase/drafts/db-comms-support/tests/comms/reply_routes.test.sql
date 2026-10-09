-- comms.reply_routes (22 §2.2, §4.8; 35 R-149): per-message reply tokens and the static support@ route.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['comms_editor']) as editor \gset
select tests.comms_message('support.ticket_reply', 'email', tests.practitioner_user(:'prc'), 'practitioner') as msg \gset

insert into comms.reply_routes (route_kind, token_sha256, message_id, target_type, target_id, allowed_sender_sha256, expires_at)
values ('message_reply', repeat('a', 64), :'msg', 'ticket', gen_random_uuid(), repeat('b', 64), now() + interval '30 days');
select throws_ok(format($$ insert into comms.reply_routes (route_kind, token_sha256, message_id, target_type, target_id, expires_at)
                           values ('message_reply', repeat('c', 64), %L, 'ticket', gen_random_uuid(), now()) $$, :'msg'),
                 '23514', null, 'comms.reply_routes.message_reply_needs_sender_lock (other senders are rejected)');
select throws_ok(format($$ insert into comms.reply_routes (route_kind, token_sha256, message_id, target_type, target_id, allowed_sender_sha256, expires_at)
                           values ('message_reply', repeat('a', 64), %L, 'ticket', gen_random_uuid(), repeat('b', 64), now()) $$, :'msg'),
                 '23505', null, 'comms.reply_routes.token_unique');
select lives_ok($$ insert into comms.reply_routes (route_kind, static_address, target_type, spam_score_threshold)
                   values ('static_inbound', 'support@in.pantheonsai.com', 'support_inbox', 5) $$,
                'comms.reply_routes.static_support_route (R-149: any sender, spam threshold)');
select throws_ok($$ insert into comms.reply_routes (route_kind, static_address, target_type)
                    values ('static_inbound', 'other@in.pantheonsai.com', 'support_inbox') $$,
                 '23514', null, 'comms.reply_routes.static_route_needs_spam_threshold');
select throws_ok($$ insert into comms.reply_routes (route_kind, static_address, target_type, target_id, spam_score_threshold)
                    values ('static_inbound', 'third@in.pantheonsai.com', 'ticket', gen_random_uuid(), 5) $$,
                 '23514', null, 'comms.reply_routes.static_route_targets_the_inbox');

select tests.act_as_staff(:'editor');
select is(tests.visible_count('comms.reply_routes'), 2, 'comms.rls.reply_routes_staff_with_comms_read');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.reply_routes'), 0, 'comms.rls.reply_routes_practitioner_denied');
select tests.reset_actor();

select * from finish();
rollback;
