-- module: iam
-- class: expand
-- forward-fix: tables are never dropped; a faulty constraint or policy is replaced by a later iam migration.
--
-- 10 Identity & Access, milestone M1 tables in final shape (10 §2.2, §6.2; 90 §4.1; 34 §3.1 retention):
-- users, contact_points, contact_point_challenges, sign_in_attempts, auth_throttles, session_contexts,
-- mfa_recovery_codes, roles, permissions, role_permissions, lab_access_policies, lab_memberships,
-- lab_membership_projects, lab_invitations, staff_members, access_requests, access_grants,
-- access_grant_revocations, access_reviews, access_review_items; the Supabase custom-access-token hook;
-- the built-in role and permission catalogue.
--
-- Cross-module references (labs.lab_orgs, labs.projects, standing.decision_records, profile.fields,
-- platform.files) are plain uuid columns validated by the owner's query at command time (00 §4, 35 R-021);
-- 10 §2.2's "FK labs.lab_orgs(id)" and the composite FK to labs.projects are therefore not created.
-- Tenant composite keys stay inside iam: (lab_org_id, membership_id) → lab_memberships (lab_org_id, id).

-- =========================================================================================================
-- Tables
-- =========================================================================================================

-- iam.users ------------------------------------------------------------------------------------------------
create table iam.users (
  id uuid not null,
  status text not null default 'active',
  access_limited_at timestamptz,
  actor_kinds_held text[] not null default '{}',
  signup_host text not null,
  locale text not null default 'en',
  time_zone text not null default 'UTC',
  first_signed_in_at timestamptz not null,
  last_signed_in_at timestamptz not null,
  mfa_enrolled_at timestamptz,
  protective_lock_id uuid,
  lock_recovery_requirements jsonb,
  lock_recovery_requirements_schema_version int not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_users primary key (id),
  constraint ck_users__status check (status in ('active','limited','deletion_scheduled','deleted')),
  constraint ck_users__actor_kinds_held check (actor_kinds_held <@ array['practitioner','lab_member','staff']::text[]),
  constraint ck_users__signup_host check (signup_host in ('app','labs','ops')),
  constraint ck_users__deleted check ((status = 'deleted') = (deleted_at is not null)),
  constraint ck_users__locale check (char_length(locale) between 2 and 35),
  constraint ck_users__time_zone check (char_length(time_zone) between 1 and 64)
);
comment on table iam.users is 'Access-side mirror of auth.users (10 §2.2). class:mutable. Retention: account_core.';
create index ix_users__status on iam.users (status) where status <> 'active';

-- Derives status from its inputs so no command can set it inconsistently (10 §2.2 users__derive_status).
-- `deletion_scheduled` is driven by iam.account_closures, which lands with E-51 (M9); this M1 version keeps a
-- deletion_scheduled value set by the closure command and derives the rest.
create or replace function iam.users__derive_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deleted_at is not null then
    new.status := 'deleted';
  elsif new.status = 'deletion_scheduled' then
    new.status := 'deletion_scheduled';
  elsif new.access_limited_at is not null then
    new.status := 'limited';
  else
    new.status := 'active';
  end if;
  return new;
end;
$$;
create trigger users__derive_status before insert or update on iam.users
  for each row execute function iam.users__derive_status();
create trigger users__set_audit_columns before insert or update on iam.users
  for each row execute function platform.set_audit_columns();

-- iam.contact_points ---------------------------------------------------------------------------------------
create table iam.contact_points (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  kind text not null,
  value_normalised text,
  value_sha256 char(64) not null,
  phone_channel text,
  is_primary boolean not null default false,
  status text not null,
  verified_at timestamptz,
  verified_via text,
  consent_security_messages_at timestamptz,
  consent_alerts_at timestamptz,
  is_bouncing boolean not null default false,
  bouncing_since timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_contact_points primary key (id),
  constraint fk_contact_points__user_id foreign key (user_id) references iam.users (id),
  constraint ck_contact_points__kind check (kind in ('email','phone')),
  constraint ck_contact_points__value_length check (char_length(value_normalised) <= 320),
  constraint ck_contact_points__value_sha256 check (value_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_contact_points__phone_channel check (phone_channel in ('sms','whatsapp') and kind = 'phone' or phone_channel is null),
  constraint ck_contact_points__status check (status in ('unverified','verified','removed','erased')),
  constraint ck_contact_points__verified_at check (status <> 'verified' or verified_at is not null),
  constraint ck_contact_points__verified_via check (verified_via in ('magic_link','email_code','google_oauth','sso','sms_code','whatsapp_code')),
  constraint ck_contact_points__bouncing check (is_bouncing or bouncing_since is null)
);
comment on table iam.contact_points is 'Verified ways to reach a user (10 §2.2). class:mutable. Retention: account_pii.';
create unique index uq_contact_points__kind_value_sha256 on iam.contact_points (kind, value_sha256) where status = 'verified';
create unique index uq_contact_points__primary_email on iam.contact_points (user_id) where kind = 'email' and is_primary and status = 'verified';
create index ix_contact_points__user_id on iam.contact_points (user_id);
create trigger contact_points__set_audit_columns before insert or update on iam.contact_points
  for each row execute function platform.set_audit_columns();

-- iam.contact_point_challenges -----------------------------------------------------------------------------
create table iam.contact_point_challenges (
  id uuid not null default app.uuid_v7(),
  contact_point_id uuid not null,
  channel text not null,
  code_sha256 char(64) not null,
  attempt_count int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pk_contact_point_challenges primary key (id),
  constraint fk_contact_point_challenges__contact_point_id foreign key (contact_point_id) references iam.contact_points (id),
  constraint ck_contact_point_challenges__channel check (channel in ('sms','whatsapp')),
  constraint ck_contact_point_challenges__code_sha256 check (code_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_contact_point_challenges__attempt_count check (attempt_count >= 0)
);
comment on table iam.contact_point_challenges is 'One-time phone verification codes, keyed hashes only (10 §2.2). class:ephemeral. Retention: ephemeral.';
create index ix_contact_point_challenges__contact_point_id on iam.contact_point_challenges (contact_point_id) where consumed_at is null;

-- iam.session_contexts -------------------------------------------------------------------------------------
create table iam.session_contexts (
  id uuid not null default app.uuid_v7(),
  session_id uuid not null,
  user_id uuid not null,
  actor_kind text not null,
  host text not null,
  lab_org_id uuid,
  auth_method text not null,
  aal text not null,
  device_label text,
  device_sha256 char(64),
  ip_city_region text,
  is_new_device boolean not null default false,
  last_seen_at timestamptz not null,
  idle_expires_at timestamptz not null,
  absolute_expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_session_contexts primary key (id),
  constraint uq_session_contexts__session_id unique (session_id),
  constraint fk_session_contexts__user_id foreign key (user_id) references iam.users (id),
  constraint ck_session_contexts__actor_kind check (actor_kind in ('pending','practitioner','lab_member','staff')),
  constraint ck_session_contexts__host check (host in ('app','labs','ops')),
  -- The host decides the actor kind (00 §5.1): app → practitioner, labs → lab_member, ops → staff.
  constraint ck_session_contexts__host_matches_actor check (
    actor_kind = 'pending'
    or (host = 'app' and actor_kind = 'practitioner')
    or (host = 'labs' and actor_kind = 'lab_member')
    or (host = 'ops' and actor_kind = 'staff')),
  constraint ck_session_contexts__lab_org_id check (actor_kind <> 'lab_member' or lab_org_id is not null),
  -- No phone method: phone numbers are never an authentication factor (D-12, D-52, I-10-11).
  constraint ck_session_contexts__auth_method check (auth_method in ('email_link','email_code','google_oauth','sso_saml','sso_oidc')),
  constraint ck_session_contexts__aal check (aal in ('aal1','aal2')),
  constraint ck_session_contexts__device_label check (char_length(device_label) <= 80),
  constraint ck_session_contexts__device_sha256 check (device_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_session_contexts__revoked_reason check (revoked_reason in ('signed_out','revoked_by_user','revoked_other_sessions','unrecognised_sign_in','membership_suspended','grant_revoked','protective_lock','account_deleted','policy_expired','security_admin')),
  constraint ck_session_contexts__revoked check ((revoked_at is null) = (revoked_reason is null))
);
comment on table iam.session_contexts is 'Actor kind, policy expiry and revocation of each Supabase session (10 §2.2). class:mutable. Retention: session_context.';
create index ix_session_contexts__user_id__active on iam.session_contexts (user_id) where revoked_at is null;
create trigger session_contexts__set_audit_columns before insert or update on iam.session_contexts
  for each row execute function platform.set_audit_columns();

-- iam.mfa_recovery_codes -----------------------------------------------------------------------------------
create table iam.mfa_recovery_codes (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  batch_id uuid not null,
  code_sha256 char(64) not null,
  used_at timestamptz,
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pk_mfa_recovery_codes primary key (id),
  constraint fk_mfa_recovery_codes__user_id foreign key (user_id) references iam.users (id),
  constraint uq_mfa_recovery_codes__user_id__code_sha256 unique (user_id, code_sha256),
  constraint ck_mfa_recovery_codes__code_sha256 check (code_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table iam.mfa_recovery_codes is 'Single-use MFA recovery codes, keyed hashes only (10 §2.2). class:mutable. Retention: ephemeral.';
create index ix_mfa_recovery_codes__user_id__live on iam.mfa_recovery_codes (user_id) where used_at is null and superseded_at is null;

-- iam.auth_throttles ---------------------------------------------------------------------------------------
create table iam.auth_throttles (
  id uuid not null default app.uuid_v7(),
  throttle_key text not null,
  window_started_at timestamptz not null,
  attempt_count int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  constraint pk_auth_throttles primary key (id),
  constraint uq_auth_throttles__throttle_key unique (throttle_key),
  constraint ck_auth_throttles__throttle_key check (throttle_key ~ '^[a-z_]+:[a-z_]+:[0-9a-zA-Z_-]+$'),
  constraint ck_auth_throttles__attempt_count check (attempt_count >= 0)
);
comment on table iam.auth_throttles is 'Exact counters for auth throttles only (10 §2.2, 35 R-088). class:ephemeral. Retention: ephemeral.';

-- iam.sign_in_attempts -------------------------------------------------------------------------------------
create table iam.sign_in_attempts (
  id uuid not null default app.uuid_v7(),
  email_sha256 char(64) not null,
  email_masked text not null,
  browser_nonce_sha256 char(64) not null,
  next_path text,
  status text not null,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pk_sign_in_attempts primary key (id),
  constraint ck_sign_in_attempts__email_sha256 check (email_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_sign_in_attempts__browser_nonce_sha256 check (browser_nonce_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_sign_in_attempts__email_masked check (char_length(email_masked) <= 320),
  -- Same-origin path only (open-redirect guard): starts with one slash, never `//`.
  constraint ck_sign_in_attempts__next_path check (next_path ~ '^/' and next_path !~ '^//'),
  constraint ck_sign_in_attempts__status check (status in ('sent','completed','completed_elsewhere','expired'))
);
comment on table iam.sign_in_attempts is 'One row per Continue on S-01 (10 §2.2). class:ephemeral. Retention: ephemeral.';

-- iam.roles · iam.permissions · iam.role_permissions -------------------------------------------------------
create table iam.roles (
  id uuid not null default app.uuid_v7(),
  code text not null,
  actor_kind text not null,
  name text not null,
  description text not null,
  requires_mfa boolean not null default false,
  is_two_person_grant boolean not null default false,
  is_builtin boolean not null default true,
  lab_org_id uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_roles primary key (id),
  constraint uq_roles__code unique (code),
  constraint ck_roles__code check (code ~ '^[a-z_]+$'),
  constraint ck_roles__actor_kind check (actor_kind in ('lab_member','staff')),
  constraint ck_roles__lab_org_id check (is_builtin or lab_org_id is not null),
  constraint ck_roles__status check (status in ('active','retired'))
);
comment on table iam.roles is 'Role catalogue (00 §5.5, 10 §2.2). class:reference. Retention: reference.';
create trigger roles__set_audit_columns before insert or update on iam.roles
  for each row execute function platform.set_audit_columns();

create table iam.permissions (
  id uuid not null default app.uuid_v7(),
  code text not null,
  actor_kind text not null,
  owner_module text not null,
  description text not null,
  constraint pk_permissions primary key (id),
  constraint uq_permissions__code unique (code),
  constraint ck_permissions__code check (code ~ '^[a-z_]+:(read|read_masked|reveal_pii|write|decide|approve|export|configure)$'),
  constraint ck_permissions__actor_kind check (actor_kind in ('lab_member','staff','api_key')),
  constraint ck_permissions__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform'))
);
comment on table iam.permissions is '<resource>:<verb> permission catalogue (00 §5.5). class:reference. Retention: reference.';

create table iam.role_permissions (
  id uuid not null default app.uuid_v7(),
  role_id uuid not null,
  permission_id uuid not null,
  created_at timestamptz not null default now(),
  constraint pk_role_permissions primary key (id),
  constraint fk_role_permissions__role_id foreign key (role_id) references iam.roles (id),
  constraint fk_role_permissions__permission_id foreign key (permission_id) references iam.permissions (id),
  constraint uq_role_permissions__role_id__permission_id unique (role_id, permission_id)
);
comment on table iam.role_permissions is 'Role → permission mapping (10 §2.2). class:reference. Retention: reference.';

-- iam.lab_access_policies ----------------------------------------------------------------------------------
create table iam.lab_access_policies (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  allow_email_link boolean not null default true,
  allow_google boolean not null default false,
  mfa_required_all boolean not null default false,
  session_max_hours int,
  guest_max_days int,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_lab_access_policies primary key (id),
  constraint uq_lab_access_policies__lab_org_id unique (lab_org_id),
  constraint uq_lab_access_policies__lab_org_id__id unique (lab_org_id, id),
  constraint ck_lab_access_policies__session_max_hours check (session_max_hours between 1 and 720),
  constraint ck_lab_access_policies__guest_max_days check (guest_max_days between 1 and 90)
);
comment on table iam.lab_access_policies is 'Per-tenant sign-in policy (L-21). class:mutable. Retention: operational.';
create trigger lab_access_policies__set_audit_columns before insert or update on iam.lab_access_policies
  for each row execute function platform.set_audit_columns();

-- iam.lab_memberships --------------------------------------------------------------------------------------
create table iam.lab_memberships (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  user_id uuid,
  role_id uuid not null,
  project_scope text not null,
  status text not null,
  invitation_id uuid,
  is_sso_managed boolean not null default false,
  expires_at timestamptz,
  joined_at timestamptz,
  suspended_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_lab_memberships primary key (id),
  constraint uq_lab_memberships__lab_org_id__id unique (lab_org_id, id),
  constraint fk_lab_memberships__user_id foreign key (user_id) references iam.users (id),
  constraint fk_lab_memberships__role_id foreign key (role_id) references iam.roles (id),
  constraint ck_lab_memberships__user_id check (status = 'invited' or user_id is not null),
  constraint ck_lab_memberships__project_scope check (project_scope in ('all','selected')),
  constraint ck_lab_memberships__status check (status in ('invited','active','suspended','removed'))
);
comment on table iam.lab_memberships is 'A user''s membership of a lab org with one role (L-21). class:mutable. Retention: operational.';
create unique index uq_lab_memberships__lab_org_id__user_id on iam.lab_memberships (lab_org_id, user_id) where status <> 'removed';
create index ix_lab_memberships__user_id__active on iam.lab_memberships (user_id) where status = 'active';
create index ix_lab_memberships__lab_org_id__status on iam.lab_memberships (lab_org_id, status);
create trigger lab_memberships__set_audit_columns before insert or update on iam.lab_memberships
  for each row execute function platform.set_audit_columns();

-- Role must be a lab-member role (00 §5.5); staff roles are granted only through access_grants.
create or replace function iam.lab_memberships__role_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from iam.roles r where r.id = new.role_id and r.actor_kind = 'lab_member') then
    raise exception 'IAM.ROLE_NOT_LAB_ROLE' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger lab_memberships__role_guard before insert or update of role_id on iam.lab_memberships
  for each row execute function iam.lab_memberships__role_guard();

-- A tenant always keeps at least one active lab_admin (I-10-08).
create or replace function iam.lab_memberships__last_admin_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_admin_role uuid;
begin
  select r.id into v_admin_role from iam.roles r where r.code = 'lab_admin';
  if old.status = 'active' and old.role_id = v_admin_role
     and (new.status <> 'active' or new.role_id <> v_admin_role or new.lab_org_id <> old.lab_org_id) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('iam.lab_admins'), pg_catalog.hashtext(old.lab_org_id::text));
    if not exists (select 1 from iam.lab_memberships m
                    where m.lab_org_id = old.lab_org_id and m.id <> old.id
                      and m.status = 'active' and m.role_id = v_admin_role) then
      raise exception 'IAM.LAST_ADMIN' using errcode = 'check_violation',
        hint = 'Promote another member to Admin first.';
    end if;
  end if;
  return new;
end;
$$;
create trigger lab_memberships__last_admin_guard before update on iam.lab_memberships
  for each row execute function iam.lab_memberships__last_admin_guard();

-- iam.lab_membership_projects ------------------------------------------------------------------------------
create table iam.lab_membership_projects (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  membership_id uuid not null,
  project_id uuid not null,
  created_at timestamptz not null default now(),
  constraint pk_lab_membership_projects primary key (id),
  constraint uq_lab_membership_projects__lab_org_id__id unique (lab_org_id, id),
  -- Composite FK keeps the scope row inside the membership's tenant (I-10-14). The project's own tenant is
  -- validated by labs.ListProjects at command time (no cross-module FK, 00 §4, 35 R-021).
  constraint fk_lab_membership_projects__membership_id foreign key (lab_org_id, membership_id)
    references iam.lab_memberships (lab_org_id, id),
  constraint uq_lab_membership_projects__membership_id__project_id unique (membership_id, project_id)
);
comment on table iam.lab_membership_projects is 'Project restriction for project_scope = selected (10 §2.2). class:mutable. Retention: operational.';

-- iam.lab_invitations --------------------------------------------------------------------------------------
create table iam.lab_invitations (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  membership_id uuid not null,
  email_normalised text,
  email_sha256 char(64) not null,
  kind text not null,
  token_sha256 char(64) not null,
  status text not null,
  expires_at timestamptz not null,
  send_count int not null default 1,
  last_sent_at timestamptz not null,
  invited_by_user_id uuid,
  accepted_by_user_id uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_lab_invitations primary key (id),
  constraint uq_lab_invitations__lab_org_id__id unique (lab_org_id, id),
  constraint fk_lab_invitations__membership_id foreign key (lab_org_id, membership_id)
    references iam.lab_memberships (lab_org_id, id),
  constraint fk_lab_invitations__invited_by_user_id foreign key (invited_by_user_id) references iam.users (id),
  constraint fk_lab_invitations__accepted_by_user_id foreign key (accepted_by_user_id) references iam.users (id),
  constraint uq_lab_invitations__token_sha256 unique (token_sha256),
  constraint ck_lab_invitations__email_length check (char_length(email_normalised) <= 320),
  constraint ck_lab_invitations__email_sha256 check (email_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_lab_invitations__token_sha256 check (token_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_lab_invitations__kind check (kind in ('member','guest')),
  constraint ck_lab_invitations__status check (status in ('pending','accepted','revoked','expired')),
  constraint ck_lab_invitations__send_count check (send_count >= 1)
);
comment on table iam.lab_invitations is 'Time-limited lab invitations incl. guest signers (10 §2.2). class:mutable. Retention: invitation.';
create index ix_lab_invitations__lab_org_id__status on iam.lab_invitations (lab_org_id, status);
create index ix_lab_invitations__email_sha256 on iam.lab_invitations (email_sha256) where status = 'pending';
create trigger lab_invitations__set_audit_columns before insert or update on iam.lab_invitations
  for each row execute function platform.set_audit_columns();

-- iam.staff_members ----------------------------------------------------------------------------------------
create table iam.staff_members (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  display_name text not null,
  team text not null,
  is_external boolean not null default false,
  github_login text,
  external_affiliation text,
  field_ids uuid[] not null default '{}',
  manager_staff_member_id uuid,
  status text not null,
  started_on date not null,
  ended_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_staff_members primary key (id),
  constraint uq_staff_members__user_id unique (user_id),
  constraint fk_staff_members__user_id foreign key (user_id) references iam.users (id),
  constraint fk_staff_members__manager_staff_member_id foreign key (manager_staff_member_id) references iam.staff_members (id),
  constraint ck_staff_members__display_name check (char_length(display_name) between 1 and 120),
  constraint ck_staff_members__team check (team in ('vetting','supply','delivery','qa','finance','trust_safety','welfare','appeals','data','comms','legal','security','support','advocacy','content','external')),
  constraint ck_staff_members__github_login check (github_login ~ '^[A-Za-z0-9-]{1,39}$'),
  constraint ck_staff_members__status check (status in ('active','suspended','offboarded')),
  constraint ck_staff_members__ended_on check (ended_on is null or ended_on >= started_on)
);
comment on table iam.staff_members is 'People acting for Pantheons AI incl. external reviewers (10 §2.2, 35 R-087, R-089). class:mutable. Retention: staff_record.';
create unique index uq_staff_members__github_login on iam.staff_members (github_login) where github_login is not null;
create index ix_staff_members__status on iam.staff_members (status);
create trigger staff_members__set_audit_columns before insert or update on iam.staff_members
  for each row execute function platform.set_audit_columns();

-- iam.access_requests --------------------------------------------------------------------------------------
create table iam.access_requests (
  id uuid not null default app.uuid_v7(),
  requester_staff_member_id uuid not null,
  role_id uuid not null,
  client_scope text not null,
  client_lab_org_ids uuid[] not null default '{}',
  field_scope text not null,
  field_ids uuid[] not null default '{}',
  requested_days int not null,
  justification text not null,
  justification_ref text,
  status text not null,
  first_approver_staff_member_id uuid,
  second_approver_staff_member_id uuid,
  decided_at timestamptz,
  decision_note text,
  access_grant_id uuid,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_access_requests primary key (id),
  constraint fk_access_requests__requester_staff_member_id foreign key (requester_staff_member_id) references iam.staff_members (id),
  constraint fk_access_requests__role_id foreign key (role_id) references iam.roles (id),
  constraint fk_access_requests__first_approver_staff_member_id foreign key (first_approver_staff_member_id) references iam.staff_members (id),
  constraint fk_access_requests__second_approver_staff_member_id foreign key (second_approver_staff_member_id) references iam.staff_members (id),
  constraint ck_access_requests__client_scope check (client_scope in ('all','listed')),
  constraint ck_access_requests__client_lab_org_ids check (client_scope = 'all' or cardinality(client_lab_org_ids) > 0),
  constraint ck_access_requests__field_scope check (field_scope in ('all','listed')),
  constraint ck_access_requests__field_ids check (field_scope = 'all' or cardinality(field_ids) > 0),
  constraint ck_access_requests__requested_days check (requested_days > 0),
  constraint ck_access_requests__justification check (char_length(justification) between 10 and 1000),
  constraint ck_access_requests__status check (status in ('requested','awaiting_second_approval','approved','denied','withdrawn','expired')),
  constraint ck_access_requests__decision_note check (char_length(decision_note) <= 1000),
  constraint ck_access_requests__first_approver check (first_approver_staff_member_id is distinct from requester_staff_member_id),
  constraint ck_access_requests__second_approver check (
    second_approver_staff_member_id is null
    or (second_approver_staff_member_id is distinct from first_approver_staff_member_id
        and second_approver_staff_member_id is distinct from requester_staff_member_id))
);
comment on table iam.access_requests is 'Staff request for a role with scopes (A-29). class:mutable. Retention: access_history.';
create index ix_access_requests__status on iam.access_requests (status) where status in ('requested','awaiting_second_approval');
create trigger access_requests__set_audit_columns before insert or update on iam.access_requests
  for each row execute function platform.set_audit_columns();

-- iam.access_reviews · iam.access_review_items -------------------------------------------------------------
create table iam.access_reviews (
  id uuid not null default app.uuid_v7(),
  period_label text not null,
  opened_at timestamptz not null,
  due_at timestamptz not null,
  closed_at timestamptz,
  status text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_access_reviews primary key (id),
  constraint uq_access_reviews__period_label unique (period_label),
  constraint ck_access_reviews__period_label check (period_label ~ '^[0-9]{4}-Q[1-4]$'),
  constraint ck_access_reviews__status check (status in ('open','closed')),
  constraint ck_access_reviews__due_at check (due_at > opened_at)
);
comment on table iam.access_reviews is 'Quarterly staff access review (A-29). class:mutable. Retention: access_history.';
create trigger access_reviews__set_audit_columns before insert or update on iam.access_reviews
  for each row execute function platform.set_audit_columns();

-- iam.access_grants (append-only) --------------------------------------------------------------------------
create table iam.access_grants (
  id uuid not null default app.uuid_v7(),
  staff_member_id uuid not null,
  role_id uuid not null,
  client_scope text not null,
  client_lab_org_ids uuid[] not null default '{}',
  field_scope text not null,
  field_ids uuid[] not null default '{}',
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  is_break_glass boolean not null default false,
  break_glass_reason_code text,
  incident_ref text,
  access_request_id uuid,
  access_review_item_id uuid,
  supersedes_grant_id uuid,
  granted_by_staff_member_id uuid,
  second_approver_staff_member_id uuid,
  decision_record_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null default app.uid(),
  constraint pk_access_grants primary key (id),
  constraint fk_access_grants__staff_member_id foreign key (staff_member_id) references iam.staff_members (id),
  constraint fk_access_grants__role_id foreign key (role_id) references iam.roles (id),
  constraint fk_access_grants__access_request_id foreign key (access_request_id) references iam.access_requests (id),
  constraint fk_access_grants__supersedes_grant_id foreign key (supersedes_grant_id) references iam.access_grants (id),
  constraint fk_access_grants__granted_by_staff_member_id foreign key (granted_by_staff_member_id) references iam.staff_members (id),
  constraint fk_access_grants__second_approver_staff_member_id foreign key (second_approver_staff_member_id) references iam.staff_members (id),
  constraint ck_access_grants__client_scope check (client_scope in ('all','listed')),
  constraint ck_access_grants__client_lab_org_ids check (client_scope = 'all' or cardinality(client_lab_org_ids) > 0),
  constraint ck_access_grants__field_scope check (field_scope in ('all','listed')),
  constraint ck_access_grants__field_ids check (field_scope = 'all' or cardinality(field_ids) > 0),
  -- C16: every grant expires (iam.grant_requires_expiry); the cap at iam.staff_grant_max_days is a domain rule.
  constraint ck_access_grants__expires_after_start check (expires_at > starts_at),
  constraint ck_access_grants__break_glass_reason check (not is_break_glass or break_glass_reason_code is not null),
  constraint ck_access_grants__break_glass_incident check (not is_break_glass or incident_ref is not null),
  -- No self-grant (I-10-03, iam.no_self_grant): the granter is never the grantee; a second approver differs
  -- from both. A null granter is the migration bootstrap grant only (its DR is recorded).
  constraint ck_access_grants__no_self_grant check (granted_by_staff_member_id is distinct from staff_member_id),
  constraint ck_access_grants__second_approver check (
    second_approver_staff_member_id is null
    or (second_approver_staff_member_id is distinct from granted_by_staff_member_id
        and second_approver_staff_member_id is distinct from staff_member_id))
);
comment on table iam.access_grants is 'Immutable time-bound staff grants (10 §2.2). class:append_only. Retention: access_history.';
create index ix_access_grants__staff_member_id__expires_at on iam.access_grants (staff_member_id, expires_at);
create index ix_access_grants__client_lab_org_ids on iam.access_grants using gin (client_lab_org_ids);
create index ix_access_grants__expires_at on iam.access_grants (expires_at);
create index ix_access_grants__supersedes_grant_id on iam.access_grants (supersedes_grant_id) where supersedes_grant_id is not null;
create trigger access_grants__append_only before update or delete on iam.access_grants
  for each row execute function platform.forbid_mutation();
create trigger access_grants__no_truncate before truncate on iam.access_grants
  for each statement execute function platform.forbid_mutation();

create table iam.access_review_items (
  id uuid not null default app.uuid_v7(),
  access_review_id uuid not null,
  access_grant_id uuid not null,
  reviewer_staff_member_id uuid not null,
  outcome text not null,
  decided_at timestamptz,
  replacement_grant_id uuid,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_access_review_items primary key (id),
  constraint fk_access_review_items__access_review_id foreign key (access_review_id) references iam.access_reviews (id),
  constraint fk_access_review_items__access_grant_id foreign key (access_grant_id) references iam.access_grants (id),
  constraint fk_access_review_items__reviewer_staff_member_id foreign key (reviewer_staff_member_id) references iam.staff_members (id),
  constraint fk_access_review_items__replacement_grant_id foreign key (replacement_grant_id) references iam.access_grants (id),
  constraint uq_access_review_items__access_review_id__access_grant_id unique (access_review_id, access_grant_id),
  constraint ck_access_review_items__outcome check (outcome in ('pending','confirmed','revoked','lapsed')),
  constraint ck_access_review_items__note check (char_length(note) <= 500)
);
comment on table iam.access_review_items is 'One grant under quarterly review (A-29). class:mutable. Retention: access_history.';
create trigger access_review_items__set_audit_columns before insert or update on iam.access_review_items
  for each row execute function platform.set_audit_columns();

alter table iam.access_grants
  add constraint fk_access_grants__access_review_item_id foreign key (access_review_item_id) references iam.access_review_items (id);

-- iam.access_grant_revocations (append-only) ---------------------------------------------------------------
create table iam.access_grant_revocations (
  id uuid not null default app.uuid_v7(),
  access_grant_id uuid not null,
  kind text not null,
  reason_code text not null,
  revoked_by_staff_member_id uuid,
  decision_record_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_access_grant_revocations primary key (id),
  constraint uq_access_grant_revocations__access_grant_id unique (access_grant_id),
  constraint fk_access_grant_revocations__access_grant_id foreign key (access_grant_id) references iam.access_grants (id),
  constraint fk_access_grant_revocations__revoked_by_staff_member_id foreign key (revoked_by_staff_member_id) references iam.staff_members (id),
  constraint ck_access_grant_revocations__kind check (kind in ('manual','review_not_confirmed','offboarding','security_incident'))
);
comment on table iam.access_grant_revocations is 'Ends a grant before its expiry (10 §2.2). class:append_only. Retention: access_history.';
create trigger access_grant_revocations__append_only before update or delete on iam.access_grant_revocations
  for each row execute function platform.forbid_mutation();
create trigger access_grant_revocations__no_truncate before truncate on iam.access_grant_revocations
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Row-level security (10 §6.2). Every table: enabled and forced; named policies; writer_iam writes;
-- app_system reads everything; platform_owner reads what the app.* helpers read.
-- =========================================================================================================
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['users','contact_points','contact_point_challenges','session_contexts',
    'mfa_recovery_codes','auth_throttles','sign_in_attempts','roles','permissions','role_permissions',
    'lab_access_policies','lab_memberships','lab_membership_projects','lab_invitations','staff_members',
    'access_requests','access_reviews','access_grants','access_review_items','access_grant_revocations'] loop
    execute format('alter table iam.%I enable row level security', v_table);
    execute format('alter table iam.%I force row level security', v_table);
    execute format('revoke all on iam.%I from public, anon, authenticated', v_table);
    execute format('grant select on iam.%I to app_system', v_table);
    execute format('create policy %I on iam.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select on iam.%I to writer_iam', v_table);
    execute format('create policy %I on iam.%I for select to writer_iam using (true)', v_table || '__select__writer', v_table);
  end loop;

  -- Writer insert on every table; update on mutable tables (not on the two ledgers).
  foreach v_table in array array['users','contact_points','contact_point_challenges','session_contexts',
    'mfa_recovery_codes','auth_throttles','sign_in_attempts','lab_access_policies','lab_memberships',
    'lab_membership_projects','lab_invitations','staff_members','access_requests','access_reviews',
    'access_review_items','access_grants','access_grant_revocations'] loop
    execute format('grant insert on iam.%I to writer_iam', v_table);
    execute format('create policy %I on iam.%I for insert to writer_iam with check (true)', v_table || '__insert__writer', v_table);
  end loop;
  foreach v_table in array array['users','contact_points','contact_point_challenges','session_contexts',
    'mfa_recovery_codes','auth_throttles','sign_in_attempts','lab_access_policies','lab_memberships',
    'lab_invitations','staff_members','access_requests','access_reviews','access_review_items'] loop
    execute format('grant update on iam.%I to writer_iam', v_table);
    execute format('create policy %I on iam.%I for update to writer_iam using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;

  -- Tables read by the app.* helpers (definer functions owned by platform_owner).
  foreach v_table in array array['users','session_contexts','roles','permissions','role_permissions',
    'lab_access_policies','lab_memberships','lab_membership_projects','staff_members','access_grants',
    'access_grant_revocations'] loop
    execute format('grant select on iam.%I to platform_owner', v_table);
    execute format('create policy %I on iam.%I for select to platform_owner using (true)', v_table || '__select__kernel', v_table);
  end loop;

  -- Ephemeral tables purged by the retention executor and iam.purge_ephemeral (34 §4.2 `ephemeral`,
  -- `session_context`).
  foreach v_table in array array['contact_point_challenges','sign_in_attempts','auth_throttles',
    'mfa_recovery_codes','session_contexts'] loop
    execute format('grant select, delete on iam.%I to app_retention', v_table);
    execute format('create policy %I on iam.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on iam.%I for delete to app_retention using (true)', v_table || '__delete__retention', v_table);
  end loop;
end
$rls$;

-- lab_membership_projects rows are removed by commands when a member's project scope changes (10 §2.2).
grant delete on iam.lab_membership_projects to writer_iam;
create policy lab_membership_projects__delete__writer on iam.lab_membership_projects
  for delete to writer_iam using (true);

-- users
grant select on iam.users to authenticated;
grant update (locale, time_zone) on iam.users to authenticated;
create policy users__select__owner on iam.users for select to authenticated
  using (id = (select app.uid()));
create policy users__select__staff on iam.users for select to authenticated
  using ((select app.staff_can('accounts:read_masked')));
create policy users__update__owner_prefs on iam.users for update to authenticated
  using (id = (select app.uid())) with check (id = (select app.uid()));

-- contact_points (value_normalised is shown to staff only through RevealPii, which audits; 26 §4.6)
grant select on iam.contact_points to authenticated;
create policy contact_points__select__owner on iam.contact_points for select to authenticated
  using (user_id = (select app.uid()));
create policy contact_points__select__staff on iam.contact_points for select to authenticated
  using ((select app.staff_can('accounts:reveal_pii')));

-- system-only tables: explicit deny for request roles (30 §4.4 item 2)
grant select on iam.contact_point_challenges, iam.mfa_recovery_codes to authenticated;
create policy contact_point_challenges__select__none on iam.contact_point_challenges for select to authenticated using (false);
create policy mfa_recovery_codes__select__none on iam.mfa_recovery_codes for select to authenticated using (false);
grant select on iam.auth_throttles, iam.sign_in_attempts to authenticated, anon;
create policy auth_throttles__select__none on iam.auth_throttles for select to authenticated, anon using (false);
create policy sign_in_attempts__select__none on iam.sign_in_attempts for select to authenticated, anon using (false);

-- session_contexts
grant select on iam.session_contexts to authenticated;
create policy session_contexts__select__owner on iam.session_contexts for select to authenticated
  using (user_id = (select app.uid()));
create policy session_contexts__select__staff on iam.session_contexts for select to authenticated
  using ((select app.staff_can('accounts:read_masked')));
grant usage on schema iam to supabase_auth_admin;
grant select (session_id, actor_kind, lab_org_id, revoked_at) on iam.session_contexts to supabase_auth_admin;
create policy session_contexts__select__auth_hook on iam.session_contexts for select to supabase_auth_admin
  using (true);

-- roles, permissions, role_permissions (built-in rows written only by migration)
grant select on iam.roles, iam.permissions, iam.role_permissions to authenticated;
create policy roles__select__authenticated on iam.roles for select to authenticated using (status = 'active');
create policy permissions__select__authenticated on iam.permissions for select to authenticated using (true);
create policy role_permissions__select__authenticated on iam.role_permissions for select to authenticated using (true);

-- lab_access_policies
grant select on iam.lab_access_policies to authenticated;
create policy lab_access_policies__select__tenant on iam.lab_access_policies for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'members:read'))
         or (select app.has_lab_permission(lab_org_id, 'security:read')));

-- lab_memberships
grant select on iam.lab_memberships to authenticated;
create policy lab_memberships__select__self on iam.lab_memberships for select to authenticated
  using (user_id = (select app.uid()));
create policy lab_memberships__select__tenant on iam.lab_memberships for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'members:read')));
create policy lab_memberships__select__staff on iam.lab_memberships for select to authenticated
  using ((select app.staff_can('lab_members:read', lab_org_id)));

-- lab_membership_projects
grant select on iam.lab_membership_projects to authenticated;
create policy lab_membership_projects__select__tenant on iam.lab_membership_projects for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'members:read')));
create policy lab_membership_projects__select__staff on iam.lab_membership_projects for select to authenticated
  using ((select app.staff_can('lab_members:read', lab_org_id)));

-- lab_invitations (token hash withheld from request roles, 30 §4.4 item 4)
grant select (id, lab_org_id, membership_id, email_normalised, email_sha256, kind, status, expires_at, send_count,
              last_sent_at, invited_by_user_id, accepted_by_user_id, accepted_at, created_at, created_by,
              updated_at, updated_by, lock_version) on iam.lab_invitations to authenticated;
create policy lab_invitations__select__tenant on iam.lab_invitations for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'org:configure')));

-- staff_members (staff directory is visible to staff; the lab-facing ListStaffWithTenantAccess read model
-- (D-82) ships with L-21 as a lab-scoped definer view, 00 §6, so no tenant policy exists on the base table)
grant select on iam.staff_members to authenticated;
create policy staff_members__select__staff on iam.staff_members for select to authenticated
  using ((select app.actor_kind()) = 'staff');

-- access_requests
grant select on iam.access_requests to authenticated;
create policy access_requests__select__own on iam.access_requests for select to authenticated
  using (requester_staff_member_id = (select app.staff_member_id()));
create policy access_requests__select__approver on iam.access_requests for select to authenticated
  using ((select app.staff_can('staff_access:approve')));

-- access_grants, access_grant_revocations
grant select on iam.access_grants, iam.access_grant_revocations to authenticated;
create policy access_grants__select__own on iam.access_grants for select to authenticated
  using (staff_member_id = (select app.staff_member_id()));
create policy access_grants__select__approver on iam.access_grants for select to authenticated
  using ((select app.staff_can('staff_access:read')));
create policy access_grant_revocations__select__own on iam.access_grant_revocations for select to authenticated
  using (exists (select 1 from iam.access_grants g
                  where g.id = access_grant_revocations.access_grant_id and g.staff_member_id = (select app.staff_member_id())));
create policy access_grant_revocations__select__approver on iam.access_grant_revocations for select to authenticated
  using ((select app.staff_can('staff_access:read')));

-- access_reviews, access_review_items
grant select on iam.access_reviews, iam.access_review_items to authenticated;
create policy access_reviews__select__reviewer on iam.access_reviews for select to authenticated
  using ((select app.staff_can('staff_access:approve'))
         or exists (select 1 from iam.access_review_items i
                     where i.access_review_id = access_reviews.id and i.reviewer_staff_member_id = (select app.staff_member_id())));
create policy access_review_items__select__reviewer on iam.access_review_items for select to authenticated
  using (reviewer_staff_member_id = (select app.staff_member_id()) or (select app.staff_can('staff_access:approve')));

-- =========================================================================================================
-- Supabase custom access token hook (10 §2.2, §4.3). Adds actor_kind, user_id and practitioner_id; keeps
-- session_id; never adds roles or grants (00 §5.1). Before CompleteSignIn the actor kind is `pending`,
-- which no policy accepts. Runs as supabase_auth_admin (security invoker).
-- =========================================================================================================
create or replace function iam.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claims jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  v_user_id text := event ->> 'user_id';
  v_session_text text := v_claims ->> 'session_id';
  v_kind text;
  v_revoked timestamptz;
  v_practitioner uuid;
begin
  if v_session_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select sc.actor_kind, sc.revoked_at into v_kind, v_revoked
      from iam.session_contexts sc
     where sc.session_id = v_session_text::uuid;
  end if;
  if v_kind is null or v_revoked is not null then
    v_kind := 'pending';
  end if;
  v_claims := v_claims || pg_catalog.jsonb_build_object('actor_kind', v_kind, 'user_id', v_user_id);
  v_claims := v_claims - 'practitioner_id';
  if v_kind = 'practitioner' and v_user_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_practitioner := app.practitioner_id_for_user(v_user_id::uuid);
    if v_practitioner is not null then
      v_claims := v_claims || pg_catalog.jsonb_build_object('practitioner_id', v_practitioner);
    end if;
  end if;
  return pg_catalog.jsonb_build_object('claims', v_claims);
end;
$$;
comment on function iam.custom_access_token_hook(jsonb) is 'Supabase Auth custom access token hook (10 §2.2): actor_kind, user_id, practitioner_id.';

-- =========================================================================================================
-- Reference data: built-in roles and permissions (10 §2.2 role matrix, §6.1; 00 §5.5; 35 R-080)
-- Insert-or-update by natural key, never delete (33 §6.2 `reference`).
-- =========================================================================================================
insert into iam.roles (code, actor_kind, name, description, requires_mfa, is_two_person_grant) values
  ('lab_admin',             'lab_member', 'Admin',             'Manages members, roles, SSO and the access policy of the organisation.', true,  false),
  ('lab_project_manager',   'lab_member', 'Project manager',   'Runs projects: scope, Standards, content and deliveries.',               true,  false),
  ('lab_researcher',        'lab_member', 'Researcher',        'Reads item content and verdicts and edits Standards.',                    true,  false),
  ('lab_engineer',          'lab_member', 'Engineer',          'Configures API keys and reads deliveries.',                               true,  false),
  ('lab_security_reviewer', 'lab_member', 'Security reviewer', 'Reads the audit log and security information of the organisation.',      true,  false),
  ('lab_finance',           'lab_member', 'Finance',           'Reads billing for the organisation.',                                     false, false),
  ('lab_signer',            'lab_member', 'Signer',            'Signs SOWs for the projects in scope.',                                   true,  false),
  ('lab_guest',             'lab_member', 'Guest',             'Time-boxed access to selected projects.',                                 false, false),
  ('lab_auditor',           'lab_member', 'Auditor',           'Read-only access to the audit log, security information and quality.',   true,  false),
  ('vetting_reviewer',      'staff', 'Vetting reviewer',      'Reviews applications and qualifications.',                         true, true),
  ('verification_officer',  'staff', 'Verification officer',  'Verifies credentials and identity checks against primary sources.', true, true),
  ('supply_ops',            'staff', 'Supply operations',     'Runs panels, intake and the taxonomy.',                             true, true),
  ('delivery_lead',         'staff', 'Delivery lead',         'Runs lab projects and deliveries.',                                 true, true),
  ('qa_lead',               'staff', 'QA lead',               'Runs quality review, gold sets and calibration.',                   true, true),
  ('finance_preparer',      'staff', 'Finance preparer',      'Prepares pay runs and handles pay queries.',                        true, true),
  ('finance_approver',      'staff', 'Finance approver',      'Approves pay runs prepared by someone else.',                       true, true),
  ('ts_investigator',       'staff', 'Trust and safety investigator', 'Investigates trust and safety signals and cases.',          true, true),
  ('ts_lead',               'staff', 'Trust and safety lead', 'Decides trust and safety cases.',                                   true, true),
  ('welfare_lead',          'staff', 'Welfare lead',          'Handles welfare requests on Protected Assignments.',                true, true),
  ('appeals_reviewer',      'staff', 'Appeals reviewer',      'Independently reviews appeals.',                                    true, true),
  ('appeals_lead',          'staff', 'Appeals lead',          'Assigns and oversees appeals.',                                     true, true),
  ('data_owner',            'staff', 'Data owner',            'Owns retention, configuration, flags and jobs.',                    true, true),
  ('comms_editor',          'staff', 'Communications editor', 'Edits message templates.',                                          true, true),
  ('legal_approver',        'staff', 'Legal approver',        'Approves legal documents, retention policies and legal holds.',     true, true),
  ('security_admin',        'staff', 'Security admin',        'Administers staff access, security settings and incidents.',        true, true),
  ('support_agent',         'staff', 'Support agent',         'Answers support tickets.',                                          true, true),
  ('practitioner_advocate', 'staff', 'Practitioner Advocate', 'Supports practitioners in reviews and appeals.',                    true, true),
  ('content_designer',      'staff', 'Content designer',      'Designs product and help content.',                                 true, true),
  ('external_auditor',      'staff', 'External auditor',      'Read-only access for an external audit.',                           true, false)
on conflict (code) do update
  set actor_kind = excluded.actor_kind, name = excluded.name, description = excluded.description,
      requires_mfa = excluded.requires_mfa, is_two_person_grant = excluded.is_two_person_grant;

insert into iam.permissions (code, actor_kind, owner_module, description) values
  -- Lab permissions (10 §2.2 matrix)
  ('org:configure',        'lab_member', 'iam',      'Manage members, SSO and the organisation access policy.'),
  ('members:read',         'lab_member', 'iam',      'See the members of the organisation.'),
  ('projects:read',        'lab_member', 'labs',     'See projects.'),
  ('projects:write',       'lab_member', 'labs',     'Change projects.'),
  ('content:read',         'lab_member', 'work',     'Read item content and verdict text.'),
  ('standards:write',      'lab_member', 'labs',     'Edit Standards.'),
  ('deliveries:read',      'lab_member', 'delivery', 'Read deliveries.'),
  ('quality:read',         'lab_member', 'quality',  'Read quality results.'),
  ('sow:approve',          'lab_member', 'labs',     'Sign SOWs.'),
  ('billing:read',         'lab_member', 'labs',     'Read billing and invoices.'),
  ('audit:read',           'lab_member', 'platform', 'Read the audit log of the organisation.'),
  ('audit:export',         'lab_member', 'platform', 'Export the audit log of the organisation.'),
  ('security:read',        'lab_member', 'platform', 'Read security and data handling information.'),
  ('api_keys:configure',   'lab_member', 'iam',      'Create, rotate and revoke API keys.'),
  -- Staff permissions introduced by 10 (§2.2)
  ('staff_access:read',      'staff', 'iam', 'See staff grants and requests (A-29).'),
  ('staff_access:write',     'staff', 'iam', 'Request staff access.'),
  ('staff_access:approve',   'staff', 'iam', 'Grant, revoke and review staff access.'),
  ('staff_access:configure', 'staff', 'iam', 'Configure the staff roles matrix and break-glass policy.'),
  ('accounts:read_masked',   'staff', 'iam', 'See accounts with personal data masked.'),
  ('accounts:reveal_pii',    'staff', 'iam', 'Reveal contact details with a recorded purpose.'),
  ('accounts:write',         'staff', 'iam', 'Support actions on accounts.'),
  ('lab_members:read',       'staff', 'iam', 'See lab members of the tenants in scope.')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

-- Lab role → permission matrix (10 §2.2). "scoped" cells are granted and narrowed by project scope.
insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('lab_admin', array['org:configure','members:read','projects:read','projects:write','content:read','standards:write',
                        'deliveries:read','quality:read','sow:approve','billing:read','audit:read','audit:export',
                        'security:read','api_keys:configure']),
    ('lab_project_manager', array['members:read','projects:read','projects:write','content:read','standards:write',
                                  'deliveries:read','quality:read','security:read']),
    ('lab_researcher', array['projects:read','content:read','standards:write','deliveries:read','quality:read']),
    ('lab_engineer', array['projects:read','deliveries:read','quality:read','security:read','api_keys:configure']),
    ('lab_security_reviewer', array['members:read','projects:read','audit:read','audit:export','security:read']),
    ('lab_finance', array['projects:read','billing:read']),
    ('lab_signer', array['projects:read','sow:approve']),
    ('lab_guest', array['projects:read','content:read','quality:read','sow:approve']),
    ('lab_auditor', array['members:read','projects:read','quality:read','audit:read','audit:export','security:read']),
    -- Staff (10 §6.1): every staff role may request access; approvers and security hold the rest.
    ('security_admin', array['staff_access:read','staff_access:write','staff_access:approve','staff_access:configure',
                             'accounts:read_masked','accounts:reveal_pii','accounts:write','lab_members:read']),
    ('support_agent', array['staff_access:write','accounts:read_masked','accounts:write','lab_members:read'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from iam.roles r
  join iam.permissions p on p.code = 'staff_access:write'
 where r.actor_kind = 'staff'
on conflict (role_id, permission_id) do nothing;

-- =========================================================================================================
-- Classification (00 §14) and ownership
-- =========================================================================================================
select platform.tag_columns('iam.users', 'internal', '{"time_zone":"pii:indirect","locale":"pii:indirect"}');
select platform.tag_columns('iam.contact_points', 'internal', '{"value_normalised":"pii:direct","value_sha256":"pii:indirect"}');
select platform.tag_columns('iam.session_contexts', 'internal', '{"ip_city_region":"pii:indirect","device_label":"pii:indirect","device_sha256":"pii:indirect"}');
select platform.tag_columns('iam.sign_in_attempts', 'internal', '{"email_masked":"pii:indirect","email_sha256":"pii:indirect"}');
select platform.tag_columns('iam.lab_invitations', 'tenant:confidential', '{"email_normalised":"pii:direct","email_sha256":"pii:indirect"}');
select platform.tag_columns('iam.staff_members', 'internal', '{"display_name":"pii:direct","external_affiliation":"pii:indirect","github_login":"pii:indirect"}');
select platform.tag_columns('iam.access_requests', 'internal', '{"justification":"pii:indirect","decision_note":"pii:indirect"}');

select platform.apply_schema_ownership('iam');
revoke all on function iam.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function iam.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke all on function iam.users__derive_status() from public;
revoke all on function iam.lab_memberships__role_guard() from public;
revoke all on function iam.lab_memberships__last_admin_guard() from public;
