-- comms.topic_subscriptions (v1, M-20, 35 R-161): account or visitor subscriber, double opt-in.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['comms_editor']) as editor \gset
select tests.practitioner_user(:'prc_1') as u1 \gset

insert into comms.topic_subscriptions (topic, user_id, status, confirmed_at) values ('ledger_first_edition', :'u1', 'confirmed', now());
select throws_ok($$ insert into comms.topic_subscriptions (topic, address_sha256, address_ciphertext, address_key_id, status, confirmed_at)
                    values ('ledger_first_edition', repeat('a', 64), '\x01', 'kek_pii_v1', 'confirmed', now()) $$,
                 '23514', null, 'comms.topic_subscriptions.visitor_double_opt_in (no confirmation without an opt-in token)');
select lives_ok($$ insert into comms.topic_subscriptions (topic, address_sha256, address_ciphertext, address_key_id, opt_in_token_sha256, opt_in_sent_at)
                   values ('ledger_first_edition', repeat('a', 64), '\x01', 'kek_pii_v1', repeat('b', 64), now()) $$,
                'comms.topic_subscriptions.visitor_pending');
select throws_ok(format($$ insert into comms.topic_subscriptions (topic, user_id, address_sha256, address_ciphertext, address_key_id)
                           values ('research', %L, repeat('c', 64), '\x01', 'kek_pii_v1') $$, :'u1'),
                 '23514', null, 'comms.topic_subscriptions.one_kind_of_subscriber');
select throws_ok(format($$ insert into comms.topic_subscriptions (topic, user_id, status, confirmed_at) values ('ledger_first_edition', %L, 'confirmed', now()) $$, :'u1'),
                 '23505', null, 'comms.topic_subscriptions.one_live_subscription_per_topic');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.topic_subscriptions'), 1, 'comms.rls.topic_subscriptions_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.topic_subscriptions'), 0, 'comms.rls.topic_subscriptions_other_practitioner_denied');
select tests.act_as_staff(:'editor');
select is(tests.visible_count('comms.topic_subscriptions'), 2, 'comms.rls.topic_subscriptions_staff_with_comms_read');
select tests.act_as_anon();
select throws_ok($$ select * from comms.topic_subscriptions $$, '42501', null, 'comms.rls.topic_subscriptions_anon_denied');
select tests.reset_actor();

select * from finish();
rollback;
