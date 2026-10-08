-- platform.webhook_inbox (26 §2.2, §4.2; 35 R-092, R-126): append-only, retention-deletable; invalid
-- signatures never keep a payload; duplicates by provider event id; staff read without the payload column.
begin;
select plan(13);

select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.make_practitioner() as prc_1 \gset

select tests.act_as_writer('platform');
insert into platform.webhook_inbox (provider, endpoint, provider_event_id, provider_event_type, signature_valid, signature_scheme, raw_body_sha256, payload)
values ('stripe', '/api/webhooks/stripe', 'evt_1', 'payout.paid', true, 'stripe-v1', repeat('a', 64), '{"id": "evt_1"}');
select throws_ok($$ insert into platform.webhook_inbox (provider, endpoint, provider_event_id, signature_valid, signature_scheme, raw_body_sha256, payload)
                    values ('stripe', '/api/webhooks/stripe', 'evt_1', true, 'stripe-v1', repeat('a', 64), '{}') $$,
                 '23505', null, 'platform.webhook_inbox.duplicate_provider_event_rejected');
select throws_ok($$ insert into platform.webhook_inbox (provider, endpoint, signature_valid, signature_scheme, raw_body_sha256, payload)
                    values ('didit', '/api/webhooks/didit', false, 'hmac', repeat('b', 64), '{"x": 1}') $$,
                 '23514', null, 'platform.webhook_inbox.invalid_signature_keeps_no_payload');
select lives_ok($$ insert into platform.webhook_inbox (provider, endpoint, signature_valid, signature_scheme, raw_body_sha256)
                   values ('didit', '/api/webhooks/didit', false, 'hmac', repeat('b', 64)) $$,
                'platform.webhook_inbox.invalid_signature_counted');
select throws_ok($$ insert into platform.webhook_inbox (provider, endpoint, signature_valid, signature_scheme, raw_body_sha256)
                    values ('zendesk', '/api/webhooks/zendesk', true, 'x', repeat('c', 64)) $$,
                 '23514', null, 'platform.webhook_inbox.no_helpdesk_provider (ADR-0021)');
select tests.reset_actor();

select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.webhook_inbox), 2, 'platform.rls.webhook_inbox_staff_reads');
select throws_ok($$ select payload from platform.webhook_inbox $$, '42501', null, 'platform.rls.webhook_inbox_payload_withheld_from_request_roles');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from platform.webhook_inbox), 0, 'platform.rls.webhook_inbox_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.webhook_inbox), 0, 'platform.rls.webhook_inbox_practitioner_denied');
select tests.reset_actor();

-- Append-only for every role; app_retention deletes whole rows (00 §8.1 retention-deletable class).
select * from tests.assert_append_only('platform.webhook_inbox');
select tests.act_as_retention();
delete from platform.webhook_inbox where provider = 'didit';
select tests.reset_actor();
select is((select count(*)::int from platform.webhook_inbox where provider = 'didit'), 0, 'platform.webhook_inbox.retention_deletes_whole_rows');
select tests.act_as_retention();
select throws_like($$ update platform.webhook_inbox set provider_event_type = 'x' $$, '%', 'platform.webhook_inbox.retention_never_edits');
select tests.reset_actor();

select * from finish();
rollback;
