-- Pre-account waitlist and notifications (14 §2.2, §3.4, §4.3, §6.2): consent and double opt-in shape, the
-- email kept only as its HMAC after unsubscribe, masked staff reads, retention deletes, append-only notifications.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

select tests.stf_country('GB') as gb \gset
select tests.stf_panel(false) as pnl \gset
select tests.make_staff(array['supply_ops']) as sops \gset
select tests.make_staff(array['support_agent']) as sup \gset
select tests.make_practitioner() as prc \gset

select tests.act_as_writer('staffing');
insert into staffing.waitlist_subscriptions (id, panel_id, email, email_hmac, country_code, consent_opening_alerts, consent_text_version,
                                             confirm_token_sha256, confirm_expires_at, source_page_id)
values ('0192f2a0-0000-7000-8000-0000000a1001', :'pnl', 'canary-waitlist@example.test', repeat('e', 64), 'GB', true, 'M-19@1',
        repeat('f', 64), now() + interval '2 days', 'M-19');
select throws_like($$ insert into staffing.waitlist_subscriptions (panel_id, email, email_hmac, country_code, consent_opening_alerts,
                        consent_text_version, confirm_token_sha256, confirm_expires_at, source_page_id)
                      values ('$$ || :'pnl' || $$', 'other@example.test', repeat('1', 64), 'GB', false, 'M-19@1', repeat('f', 64), now(), 'M-19') $$,
                   '%ck_waitlist_subscriptions__consent%', 'staffing.waitlist_subscriptions: opening alerts need the ticked consent');
select throws_like($$ insert into staffing.waitlist_subscriptions (panel_id, email, email_hmac, country_code, consent_opening_alerts,
                        consent_text_version, confirm_token_sha256, confirm_expires_at, source_page_id)
                      values ('$$ || :'pnl' || $$', 'canary-waitlist@example.test', repeat('e', 64), 'GB', true, 'M-19@1', repeat('f', 64), now(), 'M-19') $$,
                   '%uq_waitlist_subscriptions__panel_email%', 'staffing.waitlist_subscriptions: one live subscription per panel and email');
select throws_like($$ insert into staffing.waitlist_subscriptions (panel_id, email, email_hmac, country_code, consent_opening_alerts,
                        consent_text_version, confirm_token_sha256, confirm_expires_at, source_page_id)
                      values ('$$ || :'pnl' || $$', 'x@example.test', repeat('2', 64), 'ZZ', true, 'M-19@1', repeat('f', 64), now(), 'M-19') $$,
                   '%fk_waitlist_subscriptions__country_code%', 'staffing.waitlist_subscriptions: the country is a platform country');
update staffing.waitlist_subscriptions set status = 'confirmed', confirmed_at = now() where id = '0192f2a0-0000-7000-8000-0000000a1001';
select throws_like($$ update staffing.waitlist_subscriptions set status = 'unsubscribed', unsubscribed_at = now()
                      where id = '0192f2a0-0000-7000-8000-0000000a1001' $$,
                   '%ck_waitlist_subscriptions__email_kept%', 'staffing.waitlist_subscriptions: after unsubscribe only the HMAC is kept');
insert into staffing.waitlist_notifications (subscription_id, trigger_type, trigger_ref, scheduled_for)
values ('0192f2a0-0000-7000-8000-0000000a1001', 'intake_opened', app.typed_id('ins', gen_random_uuid()), current_date);
select throws_like($$ insert into staffing.waitlist_notifications (subscription_id, trigger_type, trigger_ref, scheduled_for)
                      select subscription_id, trigger_type, trigger_ref, scheduled_for from staffing.waitlist_notifications $$,
                   '%uq_waitlist_notifications__subscription_trigger%', 'staffing.waitlist_notifications: one email per subscription per opening');
select tests.reset_actor();

select tests.act_as_staff(:'sops');
select is((select count(*)::int from staffing.waitlist_subscriptions), 1, 'staffing.rls.waitlist_subscriptions_staff_with_grant_reads');
select throws_ok($$ select email from staffing.waitlist_subscriptions $$, '42501', null,
                 'staffing.rls.waitlist_subscriptions_email_never_granted_to_sessions');
select is((select count(*)::int from staffing.waitlist_notifications), 1, 'staffing.rls.waitlist_notifications_staff_with_grant_reads');
select tests.act_as_staff(:'sup');
select is((select count(*)::int from staffing.waitlist_subscriptions), 0, 'staffing.rls.waitlist_subscriptions_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from staffing.waitlist_notifications), 0, 'staffing.rls.waitlist_notifications_practitioner_denied');
select tests.act_as_anon();
select throws_ok($$ select id from staffing.waitlist_subscriptions $$, '42501', null, 'staffing.rls.waitlist_subscriptions_anon_denied');
select tests.act_as_system();
select is((select email from staffing.waitlist_subscriptions), 'canary-waitlist@example.test',
          'staffing.rls.waitlist_subscriptions_system_reads_email (GetWaitlistContact)');
select tests.reset_actor();

-- Append-only notifications; retention deletes children first, then the subscription.
select tests.assert_append_only('staffing.waitlist_notifications');
select tests.act_as_retention();
delete from staffing.waitlist_notifications;
delete from staffing.waitlist_subscriptions;
select tests.reset_actor();
select is((select count(*)::int from staffing.waitlist_subscriptions), 0, 'staffing.waitlist_subscriptions: retention deletes the subscription');

select * from finish();
rollback;
