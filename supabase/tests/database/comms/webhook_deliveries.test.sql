-- comms.webhook_deliveries (22 §2.2, §3.5): tenant composite keys, one delivery per endpoint and event, retries.
begin;
select no_plan();

select tests.comms_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.comms_endpoint(:'lab_a') as ep_a \gset
select tests.comms_endpoint(:'lab_b') as ep_b \gset
select tests.comms_delivery(:'lab_a', :'ep_a') as d1 \gset

select throws_ok(format($$ insert into comms.webhook_deliveries (lab_org_id, endpoint_id, event_id, event_type, payload, payload_sha256)
                           values (%L, %L, gen_random_uuid(), 'delivery.ready', '{}', repeat('b', 64)) $$, :'lab_a', :'ep_b'),
                 '23503', null, 'comms.webhook_deliveries.no_cross_tenant_endpoint (composite key, 00 §4)');
select throws_ok(format($$ insert into comms.webhook_deliveries (lab_org_id, endpoint_id, event_id, event_type, payload, payload_sha256)
                           select lab_org_id, endpoint_id, event_id, event_type, payload, payload_sha256 from comms.webhook_deliveries where id = %L $$, :'d1'),
                 '23505', null, 'comms.webhook_fanout: one delivery per endpoint and event');

select tests.act_as_writer('comms');
update comms.webhook_deliveries set status = 'delivering', attempt_count = 1 where id = :'d1';
select throws_ok(format($$ update comms.webhook_deliveries set status = 'retrying' where id = %L $$, :'d1'), '23514', null,
                 'comms.webhook_deliveries.retry_has_next_attempt');
update comms.webhook_deliveries set status = 'failed', last_status_code = 400, last_error_class = 'http_4xx' where id = :'d1';
select lives_ok(format($$ update comms.webhook_deliveries set status = 'pending' where id = %L $$, :'d1'),
                'comms.webhook_deliveries.replay: failed -> pending keeps the webhook-id');
select throws_like(format($$ update comms.webhook_deliveries set payload = '{"x": 1}' where id = %L $$, :'d1'),
                   'APPEND_ONLY_VIOLATION%', 'comms.webhook_deliveries.payload_immutable');
select throws_like(format($$ update comms.webhook_deliveries set status = 'succeeded', succeeded_at = now() where id = %L $$, :'d1'),
                   'COMMS.DELIVERY_TRANSITION_INVALID%', 'comms.webhook_deliveries.transitions: pending cannot succeed without delivering');
select tests.reset_actor();

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('comms.webhook_deliveries'), 1, 'comms.rls.webhook_deliveries_tenant_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select is(tests.visible_count('comms.webhook_deliveries'), 0, 'comms.rls.webhook_deliveries_member_without_permission_denied');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('comms.webhook_deliveries', :'lab_a', :'lab_b');

select * from finish();
rollback;
