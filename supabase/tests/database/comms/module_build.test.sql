-- 22 module build: parameters, v1 channel flags and platform.receive_webhook for Resend payloads. Templates and the
-- static support route are installed by comms.SyncCatalogue (tested in modules/comms/test/int).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- Parameters and flags (22 §4.3, §4.6, §7)
select is((select count(*)::int from platform.config_parameters where owner_module = 'comms'
            and key in ('comms.resend_daily_limit','comms.resend_monthly_limit','comms.resend_daily_reserve','comms.resend_nudge_headroom',
                        'comms.budget_alert_bps','comms.upgrade_day_sends','comms.upgrade_month_sends','comms.rights_email_alert_minutes',
                        'comms.webhook_max_attempts','comms.webhook_secret_overlap_hours')),
          10, 'comms.parameters_seeded: budget, rights watch and webhook parameters resolve');
select is((select value from platform.get_parameter('comms.resend_daily_limit')), '100'::jsonb, 'comms.parameters_seeded: free tier 100/day (02 row 9)');
select is((select value from platform.get_parameter('comms.resend_daily_reserve')), '30'::jsonb, 'comms.budget.reserve_for_rights: 30 slots kept for p0/p1');
select is((select count(*)::int from platform.feature_flags where key in ('comms.push','comms.sms','comms.chat')), 3,
          'comms.v1_channels_flagged: push, SMS and chat are behind flags');

-- platform.receive_webhook (00 §14)
select tests.act_as_writer('comms');
select is((select duplicate from platform.receive_webhook('resend', '/api/webhooks/resend', 'msg_sample_1', 'email.delivered', true, 'svix',
            repeat('a', 64), '{"type":"email.delivered"}'::jsonb)), false, 'comms.webhook_inbox.stored_once: first delivery stored');
select is((select duplicate from platform.receive_webhook('resend', '/api/webhooks/resend', 'msg_sample_1', 'email.delivered', true, 'svix',
            repeat('a', 64), '{"type":"email.delivered"}'::jsonb)), true, 'comms.webhook_inbox.stored_once: redelivery is a duplicate');
select is(tests.sqlstate_of($$select * from platform.receive_webhook('stripe', '/api/webhooks/stripe', 'evt_1', null, true, 'stripe', repeat('b', 64), '{}'::jsonb)$$),
          '42501', 'comms.webhook_inbox.own_provider_only: writer_comms cannot store another provider''s webhooks');
select tests.reset_actor();
select tests.act_as_writer('pay');
select is(tests.sqlstate_of($$select * from platform.receive_webhook('resend', '/x', 'msg_2', null, true, 'svix', repeat('c', 64), '{}'::jsonb)$$),
          '42501', 'comms.webhook_inbox.own_provider_only: other writers cannot store Resend webhooks');
select tests.reset_actor();

select * from finish();
rollback;
