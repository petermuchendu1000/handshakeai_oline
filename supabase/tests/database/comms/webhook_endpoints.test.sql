-- comms.webhook_endpoints (22 §2.2, §3.4; COM-9): tenant rows, secrets never selectable, state machine.
begin;
select no_plan();

select tests.comms_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.comms_endpoint(:'lab_a') as ep \gset
select tests.make_staff(array['security_admin']) as secadmin \gset

-- COM-9: secret columns are withheld from request and job roles.
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('comms.webhook_endpoints'), 1, 'comms.rls.webhook_endpoints_tenant_reads (webhooks:read)');
select throws_ok($$ select secret_ciphertext from comms.webhook_endpoints $$, '42501', null,
                 'comms.webhook_secret_not_selectable: lab admins never read the signing secret');
select throws_ok($$ select previous_secret_ciphertext from comms.webhook_endpoints $$, '42501', null,
                 'comms.webhook_secret_not_selectable: nor the previous secret');
select throws_ok($$ select secret_key_id from comms.webhook_endpoints $$, '42501', null,
                 'comms.webhook_secret_not_selectable: nor the KEK id');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('comms.webhook_endpoints'), 0, 'comms.rls.webhook_endpoints_member_without_permission_denied');
select tests.act_as_system();
select throws_ok($$ select secret_ciphertext from comms.webhook_endpoints $$, '42501', null,
                 'comms.webhook_secret_not_selectable: jobs read endpoints without the secret');
select is(tests.visible_count('comms.webhook_endpoints'), 1, 'comms.rls.webhook_endpoints_system_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.webhook_endpoints'), 0, 'comms.rls.webhook_endpoints_practitioner_denied');
select tests.act_as_staff(:'secadmin');
select is(tests.visible_count('comms.webhook_endpoints'), 1, 'comms.rls.webhook_endpoints_staff_with_webhooks_read');
select tests.reset_actor();

-- 22 §3.4 transitions; https only.
select tests.act_as_writer('comms');
select throws_ok(format($$ update comms.webhook_endpoints set status = 'active' where id = %L $$, :'ep'), '23514', null,
                 'comms.webhook_endpoints.verified_before_active');
update comms.webhook_endpoints set status = 'active', verified_at = now() where id = :'ep';
select throws_ok(format($$ update comms.webhook_endpoints set status = 'disabled' where id = %L $$, :'ep'), '23514', null,
                 'comms.webhook_endpoints.disabled_has_reason');
update comms.webhook_endpoints set status = 'revoked', secret_ciphertext = '\x00'::bytea where id = :'ep';
select throws_like(format($$ update comms.webhook_endpoints set status = 'active' where id = %L $$, :'ep'),
                   'COMMS.ENDPOINT_TRANSITION_INVALID%', 'comms.webhook_endpoints.revoked_is_terminal');
select throws_like(format($$ update comms.webhook_endpoints set lab_org_id = %L where id = %L $$, :'lab_b', :'ep'),
                   'APPEND_ONLY_VIOLATION%', 'comms.webhook_endpoints.tenant_immutable');
select throws_ok(format($$ insert into comms.webhook_endpoints (lab_org_id, url, event_types, secret_ciphertext, secret_key_id)
                           values (%L, 'http://insecure.example.test', '{delivery.ready}', '\x01', 'kek_secrets_v1') $$, :'lab_a'),
                 '23514', null, 'comms.webhook_endpoints.https_only');
select throws_ok(format($$ insert into comms.webhook_endpoints (lab_org_id, url, event_types, secret_ciphertext, secret_key_id)
                           values (%L, 'https://ok.example.test', '{everything}', '\x01', 'kek_secrets_v1') $$, :'lab_a'),
                 '23514', null, 'comms.webhook_endpoints.published_catalogue_only (22 §5.3.1)');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('comms.webhook_endpoints', :'lab_a', :'lab_b');

select * from finish();
rollback;
