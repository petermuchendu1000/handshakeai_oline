-- comms.webhook_delivery_attempts (22 §2.2): append-only attempt log, tenant-scoped.
begin;
select no_plan();

select tests.comms_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.comms_delivery(:'lab_a', tests.comms_endpoint(:'lab_a')) as d1 \gset
select tests.comms_delivery(:'lab_b', tests.comms_endpoint(:'lab_b')) as d2 \gset

insert into comms.webhook_delivery_attempts (lab_org_id, delivery_id, attempt_no, requested_at, status_code, duration_ms, error_class, response_excerpt)
values (:'lab_a', :'d1', 1, now(), 503, 120, 'http_5xx', 'Service unavailable');
select throws_ok(format($$ insert into comms.webhook_delivery_attempts (lab_org_id, delivery_id, attempt_no, requested_at, duration_ms)
                           values (%L, %L, 1, now(), 10) $$, :'lab_a', :'d1'),
                 '23505', null, 'comms.deliver_webhooks: attempt numbers are unique per delivery');
select throws_ok(format($$ insert into comms.webhook_delivery_attempts (lab_org_id, delivery_id, attempt_no, requested_at, duration_ms)
                           values (%L, %L, 1, now(), 10) $$, :'lab_a', :'d2'),
                 '23503', null, 'comms.webhook_delivery_attempts.no_cross_tenant_delivery');
select throws_ok(format($$ insert into comms.webhook_delivery_attempts (lab_org_id, delivery_id, attempt_no, requested_at, duration_ms, response_excerpt)
                           values (%L, %L, 2, now(), 10, repeat('x', 201)) $$, :'lab_a', :'d1'),
                 '23514', null, 'comms.webhook_delivery_attempts.excerpt_capped');

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('comms.webhook_delivery_attempts'), 1, 'comms.rls.webhook_delivery_attempts_tenant_reads');
select tests.reset_actor();
select * from tests.assert_append_only('comms.webhook_delivery_attempts');
select * from tests.assert_cross_tenant_denied('comms.webhook_delivery_attempts', :'lab_a', :'lab_b');

select * from finish();
rollback;
