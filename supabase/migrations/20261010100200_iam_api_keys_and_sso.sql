-- module: iam
-- class: expand
-- forward-fix: tables are never dropped; a faulty constraint or policy is replaced by a later iam migration.
--
-- iam.api_keys, iam.api_key_projects, iam.sso_connections, iam.sso_connection_domains (10 §2.2, §3.6, §3.10;
-- L-17, L-21). The schema ships at MVP so ActorKind = 'api_key' is real from day one; the L-17 and SSO
-- surfaces are v1 behind flags iam.lab_api and iam.lab_sso.
--
-- labs.lab_orgs and labs.projects are referenced by plain uuid (00 §4, 35 R-021); the tenant composite keys
-- stay inside iam so a child row can never cross tenants (I-10-14).

create table iam.api_keys (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  name text not null,
  key_prefix text not null,
  secret_sha256 char(64) not null,
  scopes text[] not null,
  project_scope text not null default 'all',
  ip_allowlist cidr[],
  expires_at timestamptz not null,
  status text not null default 'active',
  created_by_user_id uuid not null,
  rotated_from_id uuid,
  revoked_at timestamptz,
  revoked_by_user_id uuid,
  revoke_reason text,
  last_used_at timestamptz,
  last_used_ip_region text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_api_keys primary key (id),
  constraint uq_api_keys__lab_org_id__id unique (lab_org_id, id),
  constraint uq_api_keys__key_prefix unique (key_prefix),
  constraint fk_api_keys__created_by_user_id foreign key (created_by_user_id) references iam.users (id),
  constraint fk_api_keys__revoked_by_user_id foreign key (revoked_by_user_id) references iam.users (id),
  constraint fk_api_keys__rotated_from_id foreign key (rotated_from_id) references iam.api_keys (id),
  constraint ck_api_keys__name check (char_length(name) between 1 and 80),
  constraint ck_api_keys__key_prefix check (key_prefix ~ '^pak_[0-9a-z]{8}$'),
  -- I-10-12: keys always expire and never carry a scope outside the four L-17 scopes.
  constraint ck_api_keys__scopes check (scopes <@ array['items:write','deliveries:read','quality:read','standards:read']::text[] and cardinality(scopes) > 0),
  constraint ck_api_keys__project_scope check (project_scope in ('all','selected')),
  constraint ck_api_keys__status check (status in ('active','revoked','expired')),
  constraint ck_api_keys__revoke_reason check (revoke_reason in ('user_revoked','rotated','member_removed','security_incident')),
  constraint ck_api_keys__revoked check ((status = 'revoked') = (revoked_at is not null))
);
comment on table iam.api_keys is 'Lab API credentials (10 §2.2, L-17). class:mutable. Retention: api_key_record.';
create index ix_api_keys__lab_org_id__status on iam.api_keys (lab_org_id, status);
create index ix_api_keys__expires_at on iam.api_keys (expires_at) where status = 'active';
create trigger api_keys__set_audit_columns before insert or update on iam.api_keys
  for each row execute function platform.set_audit_columns();

create table iam.api_key_projects (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  api_key_id uuid not null,
  project_id uuid not null,
  created_at timestamptz not null default now(),
  constraint pk_api_key_projects primary key (id),
  constraint fk_api_key_projects__api_key_id foreign key (lab_org_id, api_key_id) references iam.api_keys (lab_org_id, id),
  constraint uq_api_key_projects__api_key_id__project_id unique (api_key_id, project_id)
);
comment on table iam.api_key_projects is 'Project restriction of an API key (10 §2.2). class:mutable. Retention: api_key_record.';

create table iam.sso_connections (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  protocol text not null,
  provider_ref text,
  idp_display_name text not null,
  status text not null default 'draft',
  is_enforced boolean not null default false,
  jit_role_id uuid,
  scim_status text not null default 'off',
  last_error_code text,
  last_admin_sso_sign_in_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_sso_connections primary key (id),
  constraint uq_sso_connections__lab_org_id__id unique (lab_org_id, id),
  constraint uq_sso_connections__provider_ref unique (provider_ref),
  constraint fk_sso_connections__jit_role_id foreign key (jit_role_id) references iam.roles (id),
  constraint ck_sso_connections__protocol check (protocol in ('saml','oidc')),
  constraint ck_sso_connections__idp_display_name check (char_length(idp_display_name) <= 80),
  constraint ck_sso_connections__status check (status in ('draft','verifying','active','disabled')),
  -- I-10-17: enforcement is only ever set on an active connection (the tested-admin guard is a domain rule).
  constraint ck_sso_connections__enforced check (not is_enforced or status = 'active'),
  constraint ck_sso_connections__scim_status check (scim_status in ('off','active'))
);
comment on table iam.sso_connections is 'Per-tenant SAML or OIDC connection (10 §2.2, L-21). class:mutable. Retention: tenant lifetime.';
create index ix_sso_connections__lab_org_id__status on iam.sso_connections (lab_org_id, status);
create trigger sso_connections__set_audit_columns before insert or update on iam.sso_connections
  for each row execute function platform.set_audit_columns();

create table iam.sso_connection_domains (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  sso_connection_id uuid not null,
  domain text not null,
  verification_token text not null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pk_sso_connection_domains primary key (id),
  constraint fk_sso_connection_domains__sso_connection_id foreign key (lab_org_id, sso_connection_id) references iam.sso_connections (lab_org_id, id),
  constraint uq_sso_connection_domains__domain unique (domain),
  constraint ck_sso_connection_domains__domain check (domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$')
);
comment on table iam.sso_connection_domains is 'Domains a tenant claims for SSO discovery (10 §2.2). class:mutable. Retention: tenant lifetime.';
create index ix_sso_connection_domains__sso_connection_id on iam.sso_connection_domains (sso_connection_id);

-- Row-level security (10 §6.2). Tenant reads through app.has_lab_permission; secret_sha256 and the
-- verification token are never granted to request roles (30 §4.4 item 4).
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['api_keys','api_key_projects','sso_connections','sso_connection_domains'] loop
    execute format('alter table iam.%I enable row level security', v_table);
    execute format('alter table iam.%I force row level security', v_table);
    execute format('revoke all on iam.%I from public, anon, authenticated', v_table);
    execute format('grant select on iam.%I to app_system', v_table);
    execute format('create policy %I on iam.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select, insert, update, delete on iam.%I to writer_iam', v_table);
    execute format('create policy %I on iam.%I for select to writer_iam using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on iam.%I for insert to writer_iam with check (true)', v_table || '__insert__writer', v_table);
    execute format('create policy %I on iam.%I for update to writer_iam using (true) with check (true)', v_table || '__update__writer', v_table);
    execute format('create policy %I on iam.%I for delete to writer_iam using (true)', v_table || '__delete__writer', v_table);
  end loop;
  -- app.has_lab_permission reads api_keys for api_key actors (10 §2.2 helper table).
  foreach v_table in array array['api_keys','api_key_projects'] loop
    execute format('grant select on iam.%I to platform_owner', v_table);
    execute format('create policy %I on iam.%I for select to platform_owner using (true)', v_table || '__select__kernel', v_table);
  end loop;
end
$rls$;

grant select (id, lab_org_id, name, key_prefix, scopes, project_scope, ip_allowlist, expires_at, status,
              created_by_user_id, rotated_from_id, revoked_at, revoked_by_user_id, revoke_reason, last_used_at,
              last_used_ip_region, created_at, created_by, updated_at, updated_by, lock_version)
  on iam.api_keys to authenticated;
create policy api_keys__select__tenant on iam.api_keys for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'api_keys:configure')));
create policy api_keys__select__staff on iam.api_keys for select to authenticated
  using ((select app.staff_can('lab_members:read', lab_org_id)));

grant select on iam.api_key_projects to authenticated;
create policy api_key_projects__select__tenant on iam.api_key_projects for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'api_keys:configure')));

grant select on iam.sso_connections to authenticated;
create policy sso_connections__select__tenant on iam.sso_connections for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'org:configure'))
         or (select app.has_lab_permission(lab_org_id, 'security:read')));

grant select on iam.sso_connection_domains to authenticated;
create policy sso_connection_domains__select__tenant on iam.sso_connection_domains for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'org:configure'))
         or (select app.has_lab_permission(lab_org_id, 'security:read')));

select platform.tag_columns('iam.api_keys', 'tenant:confidential', '{"last_used_ip_region":"pii:indirect"}');
select platform.tag_columns('iam.sso_connection_domains', 'tenant:confidential', '{}');
select platform.apply_schema_ownership('iam');
