-- platform.receive_webhook grants (26 §3, 00 §14): exactly the writer roles of the modules that terminate a
-- provider webhook may store a raw delivery — and they can actually store one. Every other writer role, and the
-- request roles, are refused: the raw payload inbox is not a general-purpose table.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

\set fn 'platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid)'

-- (1)–(2) The modules that terminate a provider webhook hold execute: 22 Resend, 17 Stripe/Wise, 12 Cal.com,
-- 11 Didit, and 26 itself (the kernel owner of the inbox).
select is_empty($$
  select r from unnest(array['writer_comms','writer_platform','writer_pay','writer_vetting','writer_profile']) as r
   where not has_function_privilege(r, 'platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid)'::regprocedure, 'EXECUTE')
$$, 'platform.receive_webhook.granted_to_every_webhook_terminating_writer');

-- (3) and to nobody else: no other writer role, and no request role, may write the raw-payload inbox.
select is_empty($$
  select r.rolname
    from pg_roles r
   where (r.rolname like 'writer\_%' or r.rolname in ('authenticated','anon','app_system','app_retention','service_role'))
     and r.rolname not in ('writer_comms','writer_platform','writer_pay','writer_vetting','writer_profile')
     and has_function_privilege(r.rolname, 'platform.receive_webhook(text, text, text, text, boolean, text, text, jsonb, jsonb, uuid)'::regprocedure, 'EXECUTE')
$$, 'platform.receive_webhook.granted_to_nobody_else');

-- (4)–(7) The grant is usable, not just present: each money-rail and provider writer stores a delivery, and a
-- repeat of the same provider event id is reported as a duplicate rather than stored twice.
select tests.act_as_writer('pay');
select is((select count(*)::int from platform.receive_webhook('stripe', '/api/webhooks/stripe', 'evt_gap_1', 'payout.paid', true, 'stripe-v1', repeat('a', 64), '{"id":"evt_gap_1"}'::jsonb, '{}'::jsonb, null)), 1,
          'platform.receive_webhook.writer_pay_stores_a_stripe_delivery');
select is((select duplicate from platform.receive_webhook('stripe', '/api/webhooks/stripe', 'evt_gap_1', 'payout.paid', true, 'stripe-v1', repeat('a', 64), '{"id":"evt_gap_1"}'::jsonb, '{}'::jsonb, null)), true,
          'platform.receive_webhook.writer_pay_repeat_delivery_is_a_duplicate');
select lives_ok($$ select * from platform.receive_webhook('wise', '/api/webhooks/wise', 'wise_gap_1', 'transfers#state-change', true, 'wise-sha256', repeat('b', 64), '{"data":{}}'::jsonb, '{}'::jsonb, null) $$,
                'platform.receive_webhook.writer_pay_stores_a_wise_delivery');
-- A role is confined to its own providers even where it holds execute: 17 may not store an identity-check event.
select throws_ok($$ select * from platform.receive_webhook('didit', '/api/webhooks/didit', 'didit_gap_1', 'verification.completed', true, 'hmac', repeat('d', 64), '{}'::jsonb, '{}'::jsonb, null) $$,
                 '42501', null, 'platform.receive_webhook.writer_pay_cannot_store_another_modules_provider');
select tests.reset_actor();

select tests.act_as_writer('quality');
select throws_ok($$ select * from platform.receive_webhook('stripe', '/api/webhooks/stripe', 'evt_gap_2', 'payout.paid', true, 'stripe-v1', repeat('c', 64), '{}'::jsonb, '{}'::jsonb, null) $$,
                 '42501', null, 'platform.receive_webhook.writer_without_a_webhook_is_refused');
select tests.reset_actor();

select * from finish();
rollback;
