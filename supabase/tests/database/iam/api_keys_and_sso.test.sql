-- iam.api_keys, iam.api_key_projects, iam.sso_connections, iam.sso_connection_domains (10 §2.2, §6.2; L-17, L-21).
-- I-10-12 keys always expire and carry only the four L-17 scopes; I-10-14 a child row never crosses tenants;
-- I-10-17 enforcement needs an active connection; one tenant per domain.
begin;
select plan(13);

select tests.make_tenant('Sample Lab One') as lab_1 \gset
select tests.make_tenant('Sample Lab Two') as lab_2 \gset
select tests.lab_admin(:'lab_1') as adm_1 \gset
select tests.make_user('labs', 'eng') as usr_eng \gset

select tests.act_as_writer('iam');
insert into iam.api_keys (id, lab_org_id, name, key_prefix, secret_sha256, scopes, expires_at, created_by_user_id)
values ('0192f2a0-0000-7000-8000-0000000a1001', :'lab_1', 'Sample pipeline key', 'pak_a1b2c3d4', repeat('a', 64),
        array['items:write','deliveries:read'], now() + interval '90 days', :'adm_1');

select ok(tests.raises(format(
  $$insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, expires_at, created_by_user_id)
    values (%L, 'No expiry', 'pak_b1b2c3d4', repeat('b', 64), array['items:write'], null, %L)$$, :'lab_1', :'adm_1')),
  'iam.api_key_requires_expiry_and_scopes (expiry)');
select ok(tests.raises(format(
  $$insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, expires_at, created_by_user_id)
    values (%L, 'Empty scopes', 'pak_c1b2c3d4', repeat('c', 64), '{}'::text[], now() + interval '1 day', %L)$$, :'lab_1', :'adm_1')),
  'iam.api_key_requires_expiry_and_scopes (scopes non-empty)');
select ok(tests.raises(format(
  $$insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, expires_at, created_by_user_id)
    values (%L, 'Bad scope', 'pak_d1b2c3d4', repeat('d', 64), array['pay:read'], now() + interval '1 day', %L)$$, :'lab_1', :'adm_1')),
  'iam.api_key_requires_expiry_and_scopes (scope outside L-17)');
select ok(tests.raises(format(
  $$insert into iam.api_key_projects (lab_org_id, api_key_id, project_id)
    values (%L, '0192f2a0-0000-7000-8000-0000000a1001', gen_random_uuid())$$, :'lab_2')),
  'iam.membership_project_cross_tenant_denied (api_key_projects composite key)');

insert into iam.sso_connections (id, lab_org_id, protocol, idp_display_name, status)
values ('0192f2a0-0000-7000-8000-0000000b1001', :'lab_1', 'saml', 'Sample IdP', 'verifying');
select ok(tests.raises($$update iam.sso_connections set is_enforced = true
                          where id = '0192f2a0-0000-7000-8000-0000000b1001'$$),
  'iam.sso_enforcement_requires_tested_admin (db side: only an active connection may be enforced)');

insert into iam.sso_connection_domains (lab_org_id, sso_connection_id, domain, verification_token)
values (:'lab_1', '0192f2a0-0000-7000-8000-0000000b1001', 'sample-lab-one.test', 'tok-1');
select ok(tests.raises(format(
  $$insert into iam.sso_connections (id, lab_org_id, protocol, idp_display_name, status)
    values ('0192f2a0-0000-7000-8000-0000000b1002', %L, 'saml', 'Other IdP', 'verifying');
    insert into iam.sso_connection_domains (lab_org_id, sso_connection_id, domain, verification_token)
    values (%L, '0192f2a0-0000-7000-8000-0000000b1002', 'sample-lab-one.test', 'tok-2')$$, :'lab_2', :'lab_2')),
  'iam.sso.one_tenant_per_domain');
select ok(tests.raises($$insert into iam.sso_connection_domains (lab_org_id, sso_connection_id, domain, verification_token)
                         values (gen_random_uuid(), '0192f2a0-0000-7000-8000-0000000b1001', 'bad.test', 'tok-3')$$),
  'iam.sso.domain_cannot_cross_tenants');

-- RLS: the key secret is never granted to a request role; the tenant reads its own keys and connections.
select tests.reset_actor();
select is((select count(*)::int from information_schema.column_privileges
            where table_schema = 'iam' and table_name = 'api_keys' and column_name = 'secret_sha256'
              and grantee = 'authenticated'), 0, 'iam.secrets_never_persisted_in_clear (no column grant on secret_sha256)');

select tests.act_as_lab(:'adm_1', :'lab_1', 'aal2');
select is((select count(*)::int from iam.api_keys), 1, 'iam.rls.api_keys_tenant_reads_own');
select is((select count(*)::int from iam.sso_connections), 1, 'iam.rls.sso_connections_tenant_reads_own');

select tests.act_as_lab(tests.lab_admin(:'lab_2'), :'lab_2', 'aal2');
select is((select count(*)::int from iam.api_keys), 0, 'sec.cross_tenant_select_iam_api_keys');
select is((select count(*)::int from iam.sso_connections), 0, 'sec.cross_tenant_select_iam_sso_connections');

select tests.act_as_lab(:'usr_eng', :'lab_1', 'aal2');
select is((select count(*)::int from iam.api_keys), 0, 'iam.rls.api_keys_non_member_reads_nothing');

select * from finish();
rollback;
