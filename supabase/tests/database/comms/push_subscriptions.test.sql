-- comms.push_subscriptions (v1, S-29, D-81): owner-scoped, encrypted endpoint and keys never selectable.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
insert into comms.push_subscriptions (user_id, endpoint_sha256, endpoint_ciphertext, keys_ciphertext, key_id, user_agent_class)
values (tests.practitioner_user(:'prc_1'), repeat('f', 64), '\x01', '\x02', 'kek_secrets_v1', 'mobile');
select throws_ok($$ insert into comms.push_subscriptions (user_id, endpoint_sha256, endpoint_ciphertext, keys_ciphertext, key_id, user_agent_class)
                    values (gen_random_uuid(), repeat('f', 64), '\x01', '\x02', 'kek_secrets_v1', 'mobile') $$,
                 '23505', null, 'comms.push_subscriptions.endpoint_unique_while_active');
select throws_ok($$ update comms.push_subscriptions set revoked_at = now() $$, '23514', null, 'comms.push_subscriptions.revocation_has_reason');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.push_subscriptions'), 1, 'comms.rls.push_subscriptions_owner_reads_own');
select throws_ok($$ select endpoint_ciphertext from comms.push_subscriptions $$, '42501', null,
                 'comms.push_subscriptions.ciphertext_not_selectable (ADR-0017)');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.push_subscriptions'), 0, 'comms.rls.push_subscriptions_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.push_subscriptions'), 1, 'comms.rls.push_subscriptions_staff_with_comms_read');
select tests.reset_actor();

select * from finish();
rollback;
