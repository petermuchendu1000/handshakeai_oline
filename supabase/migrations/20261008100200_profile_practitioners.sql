-- module: profile
-- class: expand
-- forward-fix: the table is never dropped; later profile migrations add the remaining 11 tables (M4).
--
-- 11 Practitioner Profile: `profile.practitioners` only at M1 (90 §4.1), created by 11's consumer of
-- `iam.user.created` (35 R-069). Final shape per 11 §2.2 with 35 R-014 (handle check), plus the audit columns
-- every mutable aggregate carries (00 §6). `user_id` is iam.users.id: no cross-module FK (00 §4, R-021).

create table profile.practitioners (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  handle text,
  professional_name text,
  status text not null default 'active',
  profile_confirmed_at timestamptz,
  profile_reconfirmed_at timestamptz,
  declares_no_linkedin boolean not null default false,
  closed_at timestamptz,
  erased_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_practitioners primary key (id),
  constraint uq_practitioners__user_id unique (user_id),
  -- 3–30 characters, lower-case letters, digits and inner hyphens (E-36, 35 R-014).
  constraint ck_practitioners__handle check (handle ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'),
  constraint ck_practitioners__professional_name check (char_length(professional_name) <= 120),
  constraint ck_practitioners__status check (status in ('active','closed')),
  constraint ck_practitioners__closed check ((status = 'closed') = (closed_at is not null))
);
comment on table profile.practitioners is 'Practitioner aggregate root (11 §2.2). class:mutable. Retention: account_core.';
create unique index uq_practitioners__handle on profile.practitioners (lower(handle)) where handle is not null;
create index ix_practitioners__status on profile.practitioners (status);
create trigger practitioners__set_audit_columns before insert or update on profile.practitioners
  for each row execute function platform.set_audit_columns();

-- RLS (11 §6.2)
alter table profile.practitioners enable row level security;
alter table profile.practitioners force row level security;
revoke all on profile.practitioners from public, anon, authenticated;

grant select on profile.practitioners to authenticated;
grant update (professional_name, declares_no_linkedin) on profile.practitioners to authenticated;
create policy practitioners__select__owner on profile.practitioners for select to authenticated
  using (id = (select app.practitioner_id()));
create policy practitioners__select__staff on profile.practitioners for select to authenticated
  using ((select app.staff_can('profiles:read_masked')));
create policy practitioners__update__owner on profile.practitioners for update to authenticated
  using (id = (select app.practitioner_id())) with check (id = (select app.practitioner_id()));

grant select, insert, update on profile.practitioners to writer_profile;
create policy practitioners__select__writer on profile.practitioners for select to writer_profile using (true);
create policy practitioners__insert__writer on profile.practitioners for insert to writer_profile with check (true);
create policy practitioners__update__writer on profile.practitioners for update to writer_profile using (true) with check (true);

grant select on profile.practitioners to app_system;
create policy practitioners__select__system on profile.practitioners for select to app_system using (true);

-- app.practitioner_id() and app.practitioner_id_for_user() read this table as platform_owner.
grant select on profile.practitioners to platform_owner;
create policy practitioners__select__kernel on profile.practitioners for select to platform_owner using (true);

-- Permissions introduced by 11 that M1 policies use (11 §6.1); the rest arrive with their tables (M4).
insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('profiles:read_masked', 'staff', 'profile', 'See practitioner profiles with personal data masked.'),
  ('profiles:reveal_pii',  'staff', 'profile', 'Reveal practitioner identity fields with a recorded purpose.')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('vetting_reviewer',     array['profiles:read_masked','profiles:reveal_pii']),
    ('verification_officer', array['profiles:read_masked','profiles:reveal_pii']),
    ('ts_lead',              array['profiles:read_masked','profiles:reveal_pii']),
    ('support_agent',        array['profiles:read_masked'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

select platform.tag_columns('profile.practitioners', 'internal',
  '{"professional_name":"pii:direct","handle":"pii:indirect"}');
select platform.apply_schema_ownership('profile');
