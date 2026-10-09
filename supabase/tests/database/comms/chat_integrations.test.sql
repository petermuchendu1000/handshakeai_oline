-- comms.chat_integrations (v1, S-30, D-59): Slack/Teams installs per lab; token never selectable.
begin;
select no_plan();

select tests.comms_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
insert into comms.chat_integrations (lab_org_id, provider, workspace_ref, token_ciphertext, token_key_id, installed_by, installed_at)
values (:'lab_a', 'slack', 'T0FIXTURE', '\x01', 'kek_secrets_v1', tests.lab_admin(:'lab_a'), now());
select throws_ok(format($$ insert into comms.chat_integrations (lab_org_id, provider, workspace_ref, token_ciphertext, token_key_id, installed_by, installed_at)
                           values (%L, 'slack', 'T0FIXTURE', '\x01', 'kek_secrets_v1', gen_random_uuid(), now()) $$, :'lab_a'),
                 '23505', null, 'comms.chat_integrations.one_active_install_per_workspace');
select throws_ok($$ update comms.chat_integrations set status = 'revoked' $$, '23514', null, 'comms.chat_integrations.revocation_dated');

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('comms.chat_integrations'), 1, 'comms.rls.chat_integrations_tenant_reads');
select throws_ok($$ select token_ciphertext from comms.chat_integrations $$, '42501', null,
                 'comms.chat_integrations.token_not_selectable (ADR-0017)');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('comms.chat_integrations', :'lab_a', :'lab_b');

select * from finish();
rollback;
