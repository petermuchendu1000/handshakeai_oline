-- module: platform
-- class: expand
-- forward-fix: replace a faulty helper with `create or replace` in a later platform migration; roles and schemas are never dropped.
--
-- Foundation of the database (00 §2, §3, §5, §6, §8; 26 §2.2 "Reporting views and kernel functions";
-- 30 §4.4–§4.5; ADR-0016; 35 R-020, R-026, R-071, R-073, R-075, R-086, R-115).
--
-- Installs, in this order:
--   1. extensions;
--   2. roles: one non-login owner role per module schema (`<schema>_owner`, `platform_owner` owns the kernel),
--      one writer role per module schema (`writer_<schema>`), `app_system`, `app_retention`, and the login
--      roles `app_server`, `migrator`, `backup_reader`. Login roles are created NOLOGIN without a password:
--      passwords (and LOGIN) are set out of band at deploy time from Doppler (ADR-0010, ADR-0031);
--   3. the 17 module schemas plus `app` (RLS helpers);
--   4. pure helpers: UUIDv7, UUIDv5 for natural keys, Crockford base32, typed external IDs, human refs;
--   5. RLS helpers in `app` (00 §5.3): `app.uid`, `app.actor_kind`, `app.practitioner_id`, `app.staff_can`,
--      `app.has_lab_permission`, … Helpers whose owner tables land in later milestones are installed as
--      fail-closed stubs (they return false) and are replaced with `create or replace` by a platform migration
--      when their tables exist (33 §6.2: app helpers live in platform, standing or iam migrations);
--   6. generic triggers: `platform.forbid_mutation()` (append-only and TRUNCATE guard, 00 §8.2, R-115(d)) and
--      `platform.set_audit_columns()` (updated_at, updated_by, lock_version, 00 §6);
--   7. migration utilities: `platform.apply_schema_ownership(schema)` hands every object of a schema to its
--      owner role, and `platform.grant_helper_execute(fn)` grants a helper to every request and job role.
--
-- Every table created by any later migration must: enable and force RLS, carry named policies
-- (`<table>__<command>__<audience>`), grant its writer role, and (append-only) carry both
-- `<table>__append_only` and `<table>__no_truncate` triggers calling `platform.forbid_mutation()`.
-- Each module migration ends with `select platform.apply_schema_ownership('<schema>');`.

-- ---------------------------------------------------------------------------------------------------------
-- 1. Extensions
-- ---------------------------------------------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Roles (cluster-wide, so every statement is idempotent)
-- ---------------------------------------------------------------------------------------------------------
do $roles$
declare
  v_schema text;
  v_schemas text[] := array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                            'record','ledger','delivery','comms','content','support','ops','platform'];
begin
  foreach v_schema in array v_schemas loop
    -- Owner role: owns the schema's tables and security-definer functions; no login, no RLS bypass (30 §4.4.6).
    if not exists (select 1 from pg_roles where rolname = v_schema || '_owner') then
      execute format('create role %I nologin noinherit nobypassrls', v_schema || '_owner');
    end if;
    -- Writer role: INSERT/UPDATE on its own schema's mutable tables, INSERT only on its ledgers (00 §5.2).
    if not exists (select 1 from pg_roles where rolname = 'writer_' || v_schema) then
      execute format('create role %I nologin noinherit nobypassrls', 'writer_' || v_schema);
    end if;
  end loop;

  if not exists (select 1 from pg_roles where rolname = 'app_system') then
    create role app_system nologin noinherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'app_retention') then
    create role app_retention nologin noinherit nobypassrls;
  end if;

  -- Login roles (ADR-0016, 35 R-073). NOLOGIN and no password here; deploy runs
  -- `alter role <name> login password '<from Doppler>'` out of band.
  if not exists (select 1 from pg_roles where rolname = 'app_server') then
    create role app_server nologin noinherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'migrator') then
    create role migrator nologin inherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'backup_reader') then
    -- BYPASSRLS verified on Supabase Postgres 17 locally: `postgres` holds BYPASSRLS, so it may create one.
    create role backup_reader nologin inherit bypassrls;
  end if;
end
$roles$;

comment on role app_server is 'Login role of the web and jobs Workers (ADR-0016). Owns nothing; may only SET LOCAL ROLE to authenticated, anon, writer_<schema>, app_system, app_retention.';
comment on role migrator is 'Login role of the CI migration step only (35 R-073). Member of the owner roles.';
comment on role backup_reader is 'Login role of backup.yml only (ADR-0028). BYPASSRLS, select-only.';
comment on role app_system is 'Jobs and webhook processors (actor kind system). Cross-tenant SELECT through to app_system policies.';
comment on role app_retention is 'Retention executor and registered erasers only. DELETE on erasable rows; writes deletion receipts.';

alter role app_server set statement_timeout = '15s';
alter role app_server set idle_in_transaction_session_timeout = '30s';

do $grants$
declare
  v_schema text;
  v_schemas text[] := array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                            'record','ledger','delivery','comms','content','support','ops','platform'];
begin
  foreach v_schema in array v_schemas loop
    -- The migration runner (postgres locally and on Supabase; migrator in CI) must be able to create objects
    -- as, and alter objects owned by, every owner role.
    execute format('grant %I to postgres with inherit true, set true', v_schema || '_owner');
    execute format('grant %I to migrator with inherit true, set true', v_schema || '_owner');
    -- Tests and db.withActor switch into writer roles; app_server never inherits them.
    execute format('grant %I to postgres with inherit false, set true', 'writer_' || v_schema);
    execute format('grant %I to app_server with inherit false, set true', 'writer_' || v_schema);
  end loop;
  grant app_system, app_retention to postgres with inherit false, set true;
  grant app_system, app_retention to app_server with inherit false, set true;
  grant authenticated, anon to app_server with inherit false, set true;
  grant pg_read_all_data to backup_reader;
  -- Extension functions (gen_random_bytes, digest, uuid_generate_v5) are called by app.uuid_v7() in column
  -- defaults and by the kernel functions, so every request, job, writer and owner role needs the schema
  -- (Supabase grants the same to anon and authenticated).
  foreach v_schema in array v_schemas loop
    execute format('grant usage on schema extensions to %I, %I', 'writer_' || v_schema, v_schema || '_owner');
  end loop;
  grant usage on schema extensions to app_system, app_retention;
end
$grants$;

-- ---------------------------------------------------------------------------------------------------------
-- 3. Schemas
-- ---------------------------------------------------------------------------------------------------------
do $schemas$
declare
  v_schema text;
  v_schemas text[] := array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                            'record','ledger','delivery','comms','content','support','ops','platform'];
  v_writer text;
begin
  foreach v_schema in array v_schemas loop
    execute format('create schema if not exists %I', v_schema);
    execute format('alter schema %I owner to %I', v_schema, v_schema || '_owner');
    execute format('revoke all on schema %I from public', v_schema);
    execute format('grant usage, create on schema %I to %I', v_schema, v_schema || '_owner');
    -- Request and job roles see the schema; table privileges and RLS decide the rest.
    execute format('grant usage on schema %I to authenticated, anon, app_system, app_retention, %I',
                   v_schema, 'writer_' || v_schema);
    -- The kernel owner reads owner tables inside the RLS helpers and kernel functions.
    execute format('grant usage on schema %I to platform_owner', v_schema);
  end loop;
  -- Every writer role calls the platform kernel functions (00 §2) and the Standing kernel commands.
  foreach v_writer in array v_schemas loop
    execute format('grant usage on schema platform, standing to %I', 'writer_' || v_writer);
  end loop;
end
$schemas$;

create schema if not exists app;
alter schema app owner to platform_owner;
revoke all on schema app from public;
grant usage, create on schema app to platform_owner;
grant usage on schema app to authenticated, anon, app_system, app_retention, supabase_auth_admin;
do $app_usage$
declare v_schema text;
begin
  foreach v_schema in array array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                  'record','ledger','delivery','comms','content','support','ops','platform'] loop
    execute format('grant usage on schema app to %I, %I', 'writer_' || v_schema, v_schema || '_owner');
  end loop;
end
$app_usage$;

comment on schema app is 'RLS helper functions (00 §5.3), owned and migrated by 26 Platform (35 R-086).';
comment on schema platform is '26 Platform: the shared kernel.';
comment on schema iam is '10 Identity & Access.';
comment on schema profile is '11 Practitioner Profile & Credentials.';
comment on schema vetting is '12 Vetting & Qualification.';
comment on schema labs is '13 Lab Accounts & Engagements.';
comment on schema staffing is '14 Panels, Matching & Staffing.';
comment on schema work is '15 Work Execution.';
comment on schema quality is '16 Quality.';
comment on schema pay is '17 Pay & Payouts.';
comment on schema standing is '18 Standing & Appeals.';
comment on schema record is '19 Practice Record & Levels.';
comment on schema ledger is '20 Open Ledger.';
comment on schema delivery is '21 Delivery & Datasets.';
comment on schema comms is '22 Communications.';
comment on schema content is '23 Content & Benchmarks.';
comment on schema support is '24 Support.';
comment on schema ops is '25 Ops, Trust & Safety.';

-- ---------------------------------------------------------------------------------------------------------
-- 4. Migration utilities (run by the migration role only)
-- ---------------------------------------------------------------------------------------------------------

-- Grants EXECUTE on a helper to every request and job role (and revokes PUBLIC), per 30 §4.4.6.
create or replace function platform.grant_helper_execute(p_fn regprocedure)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_schema text;
begin
  execute format('revoke all on function %s from public', p_fn);
  execute format('grant execute on function %s to authenticated, anon, app_system, app_retention, platform_owner', p_fn);
  foreach v_schema in array array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                  'record','ledger','delivery','comms','content','support','ops','platform'] loop
    execute format('grant execute on function %s to %I, %I', p_fn, 'writer_' || v_schema, v_schema || '_owner');
  end loop;
end;
$$;

-- Hands every table, view, sequence and function of a schema to its owner role (`app` → platform_owner).
-- Owner roles have no RLS bypass, so FORCE ROW LEVEL SECURITY applies to them too (30 §4.4).
create or replace function platform.apply_schema_ownership(p_schema name)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_owner name := case when p_schema = 'app' then 'platform_owner' else p_schema || '_owner' end;
  r record;
begin
  for r in
    select c.oid::regclass as rel, c.relkind
      from pg_catalog.pg_class c
     where c.relnamespace = p_schema::regnamespace
       and c.relkind in ('r','p','v','m','S','f')
       and pg_catalog.pg_get_userbyid(c.relowner) <> v_owner
       -- sequences owned by a column follow their table
       and not (c.relkind = 'S' and exists (select 1 from pg_catalog.pg_depend d
                                             where d.objid = c.oid and d.deptype in ('a','i')))
  loop
    execute format('alter %s %s owner to %I',
                   case r.relkind when 'v' then 'view' when 'm' then 'materialized view'
                                  when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end,
                   r.rel, v_owner);
  end loop;
  for r in
    select p.oid::regprocedure as fn, p.prokind
      from pg_catalog.pg_proc p
     where p.pronamespace = p_schema::regnamespace
       and pg_catalog.pg_get_userbyid(p.proowner) <> v_owner
  loop
    execute format('alter %s %s owner to %I',
                   case r.prokind when 'p' then 'procedure' else 'function' end, r.fn, v_owner);
  end loop;
end;
$$;

-- PII classification comments (00 §14): tags every column of a table with p_default unless p_overrides
-- names a tag for it, and tags the table itself `pii:tagged` so the catalogue test checks it.
create or replace function platform.tag_columns(p_table regclass, p_default text, p_overrides jsonb default '{}'::jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_tag text;
  v_allowed constant text[] := array['pii:direct','pii:sensitive','pii:indirect','tenant:confidential','internal','public'];
begin
  for r in
    select a.attname from pg_catalog.pg_attribute a
     where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped
  loop
    v_tag := coalesce(p_overrides ->> r.attname, p_default);
    if not (v_tag = any (v_allowed)) then
      raise exception 'PLATFORM.UNKNOWN_CLASSIFICATION: % on %.%', v_tag, p_table, r.attname;
    end if;
    execute format('comment on column %s.%I is %L', p_table, r.attname, v_tag);
  end loop;
  execute format('comment on table %s is %L', p_table,
                 coalesce(pg_catalog.obj_description(p_table, 'pg_class') || ' ', '') || 'pii:tagged');
end;
$$;
revoke all on function platform.tag_columns(regclass, text, jsonb) from public;
grant execute on function platform.tag_columns(regclass, text, jsonb) to migrator;

revoke all on function platform.grant_helper_execute(regprocedure) from public;
revoke all on function platform.apply_schema_ownership(name) from public;
grant execute on function platform.grant_helper_execute(regprocedure), platform.apply_schema_ownership(name) to migrator;

-- ---------------------------------------------------------------------------------------------------------
-- 5. Pure helpers: identifiers (00 §3)
-- ---------------------------------------------------------------------------------------------------------

-- UUIDv7 (RFC 9562): 48-bit Unix milliseconds, version 7, variant 10, 74 random bits.
-- Postgres 17 has no native uuidv7(); when the platform offers one this becomes a thin wrapper (00 §3.1).
create or replace function app.uuid_v7()
returns uuid
language plpgsql
volatile
parallel safe
set search_path = ''
as $$
declare
  v_ms bigint := floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_bytes bytea := extensions.gen_random_bytes(16);
begin
  v_bytes := pg_catalog.set_byte(v_bytes, 0, ((v_ms >> 40) & 255)::int);
  v_bytes := pg_catalog.set_byte(v_bytes, 1, ((v_ms >> 32) & 255)::int);
  v_bytes := pg_catalog.set_byte(v_bytes, 2, ((v_ms >> 24) & 255)::int);
  v_bytes := pg_catalog.set_byte(v_bytes, 3, ((v_ms >> 16) & 255)::int);
  v_bytes := pg_catalog.set_byte(v_bytes, 4, ((v_ms >> 8) & 255)::int);
  v_bytes := pg_catalog.set_byte(v_bytes, 5, (v_ms & 255)::int);
  v_bytes := pg_catalog.set_byte(v_bytes, 6, (pg_catalog.get_byte(v_bytes, 6) & 15) | 112);  -- version 7
  v_bytes := pg_catalog.set_byte(v_bytes, 8, (pg_catalog.get_byte(v_bytes, 8) & 63) | 128);  -- variant 10
  return pg_catalog.encode(v_bytes, 'hex')::uuid;
end;
$$;
comment on function app.uuid_v7() is 'UUIDv7 primary-key default for every table (00 §3.1).';

-- Deterministic aggregate IDs for natural keys (35 R-020). The namespace UUID is itself UUIDv5 of the URL
-- `https://pantheonsai.com/ns/<namespace>` under the RFC 9562 URL namespace, so TypeScript reproduces it with
-- any UUIDv5 library: v5(v5(NAMESPACE_URL, 'https://pantheonsai.com/ns/' + namespace), natural_key).
create or replace function app.uuid_v5(p_namespace text, p_natural_key text)
returns uuid
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select extensions.uuid_generate_v5(
           extensions.uuid_generate_v5(extensions.uuid_ns_url(), 'https://pantheonsai.com/ns/' || p_namespace),
           p_natural_key);
$$;
comment on function app.uuid_v5(text, text) is 'Kernel read helper (35 R-020): deterministic aggregate_id for natural-key aggregates; namespace ''<schema>.<aggregate>''.';

-- Crockford base32 alphabet (00 §3.3): excludes I, L, O, U.
create or replace function app.crockford_encode(p_bytes bytea)
returns text
language plpgsql
immutable
strict
parallel safe
set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bits text := '';
  v_out text := '';
  v_pad int;
  i int;
begin
  for i in 0 .. pg_catalog.length(p_bytes) - 1 loop
    v_bits := v_bits || pg_catalog.lpad(pg_catalog.get_byte(p_bytes, i)::bit(8)::text, 8, '0');
  end loop;
  -- Left-pad to a multiple of five bits (128-bit UUIDs become 130 bits: 26 characters, first one 0–7).
  v_pad := (5 - pg_catalog.length(v_bits) % 5) % 5;
  v_bits := pg_catalog.repeat('0', v_pad) || v_bits;
  for i in 0 .. pg_catalog.length(v_bits) / 5 - 1 loop
    v_out := v_out || pg_catalog.substr(v_alphabet,
               pg_catalog.substr(v_bits, i * 5 + 1, 5)::bit(5)::int + 1, 1);
  end loop;
  return v_out;
end;
$$;

-- Decodes Crockford base32 to bytes of the given length; case-insensitive; I/L → 1, O → 0 (Crockford rule).
create or replace function app.crockford_decode(p_text text, p_byte_length int)
returns bytea
language plpgsql
immutable
strict
parallel safe
set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_text text := pg_catalog.translate(pg_catalog.upper(p_text), 'ILO', '110');
  v_bits text := '';
  v_pos int;
  v_out bytea;
  v_extra int;
  i int;
begin
  if v_text !~ '^[0-9A-HJKMNP-TV-Z]+$' then
    raise exception 'PLATFORM.INVALID_CROCKFORD: %', p_text using errcode = '22P02';
  end if;
  for i in 1 .. pg_catalog.length(v_text) loop
    v_pos := pg_catalog.strpos(v_alphabet, pg_catalog.substr(v_text, i, 1)) - 1;
    v_bits := v_bits || pg_catalog.lpad(v_pos::bit(5)::text, 5, '0');
  end loop;
  v_extra := pg_catalog.length(v_bits) - p_byte_length * 8;
  if v_extra < 0 or pg_catalog.strpos(pg_catalog.substr(v_bits, 1, v_extra), '1') > 0 then
    raise exception 'PLATFORM.INVALID_CROCKFORD: % does not fit % bytes', p_text, p_byte_length using errcode = '22P02';
  end if;
  v_bits := pg_catalog.substr(v_bits, v_extra + 1);
  v_out := pg_catalog.decode(pg_catalog.repeat('00', p_byte_length), 'hex');
  for i in 0 .. p_byte_length - 1 loop
    v_out := pg_catalog.set_byte(v_out, i, pg_catalog.substr(v_bits, i * 8 + 1, 8)::bit(8)::int);
  end loop;
  return v_out;
end;
$$;

-- Typed external IDs (00 §3.2): `<prefix>_<26 Crockford chars of the 128-bit UUID>`.
create or replace function app.typed_id(p_prefix text, p_id uuid)
returns text
language plpgsql
immutable
strict
parallel safe
set search_path = ''
as $$
begin
  if p_prefix !~ '^[a-z]{3,4}$' then
    raise exception 'PLATFORM.INVALID_TYPED_ID_PREFIX: %', p_prefix using errcode = '22023';
  end if;
  return p_prefix || '_' || app.crockford_encode(pg_catalog.uuid_send(p_id));
end;
$$;

-- Parses a typed ID; raises when the prefix differs from the expected one or the body is malformed.
create or replace function app.typed_id_to_uuid(p_typed_id text, p_expected_prefix text)
returns uuid
language plpgsql
immutable
strict
parallel safe
set search_path = ''
as $$
declare
  v_prefix text := pg_catalog.split_part(p_typed_id, '_', 1);
  v_body text := pg_catalog.substr(p_typed_id, pg_catalog.length(v_prefix) + 2);
begin
  if v_prefix <> p_expected_prefix or pg_catalog.length(v_body) <> 26 then
    raise exception 'PLATFORM.INVALID_TYPED_ID: expected prefix %', p_expected_prefix using errcode = '22P02';
  end if;
  return pg_catalog.encode(app.crockford_decode(v_body, 16), 'hex')::uuid;
end;
$$;

create or replace function app.is_typed_id(p_typed_id text, p_prefix text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_typed_id is not null
     and p_prefix ~ '^[a-z]{3,4}$'
     and pg_catalog.upper(p_typed_id) ~ ('^' || pg_catalog.upper(p_prefix) || '_[0-7][0-9A-HJKMNP-TV-Z]{25}$');
$$;

-- Random human reference `<PREFIX>-<6 Crockford chars>` (00 §3.3): random, not sequential.
create or replace function app.new_ref(p_prefix text)
returns text
language plpgsql
volatile
strict
set search_path = ''
as $$
begin
  if p_prefix !~ '^[A-Z]{2,3}$' then
    raise exception 'PLATFORM.INVALID_REF_PREFIX: %', p_prefix using errcode = '22023';
  end if;
  -- 30 random bits → exactly six Crockford characters.
  return p_prefix || '-' || pg_catalog.right(app.crockford_encode(extensions.gen_random_bytes(4)), 6);
end;
$$;

create or replace function app.is_ref(p_ref text, p_prefix text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_ref is not null and p_ref ~ ('^' || p_prefix || '-[0-9A-HJKMNP-TV-Z]{6}$');
$$;

-- ---------------------------------------------------------------------------------------------------------
-- 6. RLS helpers (00 §5.3; 10 §2.2 "Helper functions"; 26 §2.2; 35 R-075, R-086)
--    stable, security definer, search_path = '', owned by platform_owner; wrapped in (select …) in policies.
--    Claims are set per transaction by db.withActor in `request.jwt.claims` (00 §5.1): sub/user_id,
--    actor_kind, practitioner_id, session_id, aal; API keys: api_key_id, lab_org_id.
-- ---------------------------------------------------------------------------------------------------------

create or replace function app.claims()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb,
           '{}'::jsonb);
$$;
comment on function app.claims() is 'Request JWT claims set by db.withActor (00 §5.2); empty object when none.';

-- Raw user id of the request JWT (auth.uid(): `sub`, or `user_id`), before any session check.
create or replace function app.jwt_user_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := app.claims();
  v_text text := coalesce(nullif(pg_catalog.current_setting('request.jwt.claim.sub', true), ''),
                          v_claims ->> 'sub', v_claims ->> 'user_id');
begin
  if v_text is null or v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v_text::uuid;
end;
$$;
comment on function app.jwt_user_id() is 'auth.uid() of the request JWT without the session check; use app.uid() in policies.';

create or replace function app.aal()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app.claims() ->> 'aal', 'aal1');
$$;
comment on function app.aal() is 'Authenticator assurance level of the request JWT (aal1 or aal2).';

create or replace function app.session_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_text text := app.claims() ->> 'session_id';
begin
  if v_text is null or v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v_text::uuid;
end;
$$;

create or replace function app.is_system()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Inside a security definer function current_user is the owner, so the role GUC set by
  -- `set local role app_system` is what identifies the caller.
  select pg_catalog.current_setting('role', true) = 'app_system';
$$;
comment on function app.is_system() is 'True when the transaction runs as app_system (00 §5.3).';

-- The calling request or job role (the role GUC set by `set local role`), usable inside definer functions.
create or replace function app.calling_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), session_user::text);
$$;

-- Actor kind of the request; `anonymous` when the session context is missing, revoked, past its idle or
-- absolute expiry, belongs to another user, carries another actor kind, or the user is deleted
-- (10 §2.2, 35 R-075, I-10-06: revocation is immediate).
create or replace function app.actor_kind()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := coalesce(app.claims() ->> 'actor_kind', 'anonymous');
  v_session uuid;
  v_uid uuid;
  v_ok boolean;
begin
  if v_kind in ('practitioner', 'lab_member', 'staff') then
    v_session := app.session_id();
    v_uid := app.jwt_user_id();
    if v_session is null or v_uid is null then
      return 'anonymous';
    end if;
    select true into v_ok
      from iam.session_contexts sc
      join iam.users u on u.id = sc.user_id
     where sc.session_id = v_session
       and sc.user_id = v_uid
       and sc.actor_kind = v_kind
       and sc.revoked_at is null
       and sc.absolute_expires_at > pg_catalog.now()
       and sc.idle_expires_at > pg_catalog.now()
       and u.status <> 'deleted';
    return case when v_ok then v_kind else 'anonymous' end;
  elsif v_kind = 'api_key' then
    return 'api_key';
  elsif v_kind = 'system' then
    return case when app.is_system() then 'system' else 'anonymous' end;
  end if;
  return 'anonymous';
end;
$$;
comment on function app.actor_kind() is 'Actor kind claim, or anonymous when the session is revoked or expired (35 R-075).';

-- app.uid() (00 §5.3): auth.uid() of the request, and null when app.actor_kind() is anonymous, so a revoked or
-- expired session reads nothing through any owner policy (I-10-06, iam.revoked_session_reads_nothing).
create or replace function app.uid()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app.actor_kind() = 'anonymous' then
    return null;
  end if;
  return app.jwt_user_id();
end;
$$;
comment on function app.uid() is 'auth.uid() of the request; null when the session is revoked or expired (00 §5.3, 35 R-075).';

-- Tenant in scope for a lab session (10 §4.3 step 5): `session_contexts.lab_org_id`.
create or replace function app.session_lab_org_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lab uuid;
begin
  if app.actor_kind() <> 'lab_member' then
    return null;
  end if;
  select sc.lab_org_id into v_lab from iam.session_contexts sc where sc.session_id = app.session_id();
  return v_lab;
end;
$$;

create or replace function app.practitioner_id_for_user(p_user_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select p.id from profile.practitioners p where p.user_id = p_user_id);
end;
$$;
comment on function app.practitioner_id_for_user(uuid) is 'The practitioner id of a user, or null (35 R-086).';

-- practitioner_id claim, validated against profile.practitioners.user_id (00 §5.3).
create or replace function app.practitioner_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  v_claim text := app.claims() ->> 'practitioner_id';
begin
  if app.actor_kind() <> 'practitioner' then
    return null;
  end if;
  v_pid := app.practitioner_id_for_user(app.uid());
  if v_claim is not null and v_claim <> '' and v_claim::text <> v_pid::text then
    return null;
  end if;
  return v_pid;
end;
$$;
comment on function app.practitioner_id() is 'practitioner_id of the request, validated against profile.practitioners.user_id (00 §5.3).';

create or replace function app.staff_member_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app.actor_kind() <> 'staff' then
    return null;
  end if;
  return (select sm.id from iam.staff_members sm where sm.user_id = app.uid() and sm.status = 'active');
end;
$$;
comment on function app.staff_member_id() is 'Active staff member of the request user (10 §6.2).';

-- Staff permission check (00 §5.3, 10 §2.2, I-10-05): actor kind staff, session aal2, staff member active,
-- an active grant (started, unexpired, not revoked, not superseded) whose role holds the permission and whose
-- client and field scopes cover the arguments. A null argument puts no constraint on that scope.
create or replace function app.staff_can(p_permission text, p_lab_org_id uuid default null, p_field_id uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_permission is null or app.actor_kind() <> 'staff' or app.aal() <> 'aal2' then
    return false;
  end if;
  return exists (
    select 1
      from iam.staff_members sm
      join iam.access_grants g on g.staff_member_id = sm.id
      join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
      join iam.role_permissions rp on rp.role_id = r.id
      join iam.permissions p on p.id = rp.permission_id and p.code = p_permission
     where sm.user_id = app.uid()
       and sm.status = 'active'
       and g.starts_at <= pg_catalog.now()
       and g.expires_at > pg_catalog.now()
       and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
       and not exists (select 1 from iam.access_grants g2
                        where g2.supersedes_grant_id = g.id and g2.starts_at <= pg_catalog.now())
       and (p_lab_org_id is null or g.client_scope = 'all' or p_lab_org_id = any (g.client_lab_org_ids))
       and (p_field_id is null or g.field_scope = 'all' or p_field_id = any (g.field_ids))
  );
end;
$$;
comment on function app.staff_can(text, uuid, uuid) is 'Active, unexpired, aal2 staff grant covering the permission and scopes (00 §5.3).';

-- Lab permission check (10 §2.2, 35 R-086): the request's tenant is the session's lab_org_id; an active,
-- unexpired membership in that tenant whose role grants the permission; project scope satisfied for
-- p_project_id, else for the `request.project_id` setting; project-scoped members get nothing without a
-- project in context (fail closed). MFA (aal2) is required when the role requires it, when the org policy
-- requires it for everyone, and for every `content:read` check (35 R-080: every role that can read tenant
-- content needs MFA). API keys: `iam.api_keys` lands with L-17 (v1); until then API keys hold no permission.
create or replace function app.has_lab_permission(p_lab_org_id uuid, p_permission text, p_project_id uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_project uuid := p_project_id;
  v_setting text;
begin
  if p_lab_org_id is null or p_permission is null then
    return false;
  end if;
  v_kind := app.actor_kind();
  if v_kind <> 'lab_member' then
    return false;
  end if;
  if app.session_lab_org_id() is distinct from p_lab_org_id then
    return false;
  end if;
  if v_project is null then
    v_setting := pg_catalog.current_setting('request.project_id', true);
    if v_setting ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_project := v_setting::uuid;
    end if;
  end if;
  return exists (
    select 1
      from iam.lab_memberships m
      join iam.roles r on r.id = m.role_id and r.status = 'active' and r.actor_kind = 'lab_member'
      join iam.role_permissions rp on rp.role_id = r.id
      join iam.permissions p on p.id = rp.permission_id and p.code = p_permission
      left join iam.lab_access_policies lap on lap.lab_org_id = m.lab_org_id
     where m.lab_org_id = p_lab_org_id
       and m.user_id = app.uid()
       and m.status = 'active'
       and (m.expires_at is null or m.expires_at > pg_catalog.now())
       and (not (r.requires_mfa or coalesce(lap.mfa_required_all, false) or p_permission = 'content:read')
            or app.aal() = 'aal2')
       and (m.project_scope = 'all'
            or (v_project is not null
                and exists (select 1 from iam.lab_membership_projects mp
                             where mp.lab_org_id = m.lab_org_id
                               and mp.membership_id = m.id
                               and mp.project_id = v_project)))
  );
end;
$$;
comment on function app.has_lab_permission(uuid, text, uuid) is 'Active membership in the session tenant with a role granting the permission, project scope and MFA satisfied (35 R-086).';

-- Helpers whose owner tables land in later milestones. Fail closed until the owning milestone replaces them
-- with `create or replace` in a platform migration (owner tables: quality, work, staffing, labs, standing, support).
create or replace function app.is_referee_for(p_field_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_field_id is not null; $$;
comment on function app.is_referee_for(uuid) is 'Fail-closed stub until quality.referee_qualifications exists (16, M6).';

create or replace function app.has_active_brief_on(p_item_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_item_id is not null; $$;
comment on function app.has_active_brief_on(uuid) is 'Fail-closed stub until work.briefs exists (15, M3).';

create or replace function app.is_engaged_on(p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_engagement_id is not null; $$;
comment on function app.is_engaged_on(uuid) is 'Fail-closed stub until staffing.placements exists (14, M3).';

create or replace function app.can_read_standard(p_standard_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_standard_id is not null; $$;
comment on function app.can_read_standard(uuid) is 'Fail-closed stub until labs.standards exists (13, M5).';

create or replace function app.is_standards_author_for(p_standard_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_standard_id is not null; $$;
comment on function app.is_standards_author_for(uuid) is 'Fail-closed stub until labs.standards exists (13, M5).';

create or replace function app.can_review_submission(p_submission_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_submission_id is not null; $$;
comment on function app.can_review_submission(uuid) is 'Fail-closed stub until quality.referee_assignments exists (16, M3).';

create or replace function app.is_assigned_to_case(p_subject_type text, p_subject_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_subject_type is not null and p_subject_id is not null; $$;
comment on function app.is_assigned_to_case(text, uuid) is 'Fail-closed stub until standing.account_reviews exists (18, M2/M8).';

create or replace function app.is_advocate_for(p_practitioner_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select false and p_practitioner_id is not null; $$;
comment on function app.is_advocate_for(uuid) is 'Fail-closed stub until support.advocate_assignments exists (24, M9).';

-- ---------------------------------------------------------------------------------------------------------
-- 7. Generic triggers
-- ---------------------------------------------------------------------------------------------------------

-- Append-only enforcement (00 §8.2, 31 §8.2 M3, 35 R-115(d)).
-- Row trigger BEFORE UPDATE OR DELETE and statement trigger BEFORE TRUNCATE on every append-only table.
-- Arguments: none (strict ledger) or 'retention_deletable' [, min_age_days, age_column]: a DELETE by
-- app_retention is allowed (00 §8.1 append-only, retention-deletable class), optionally only for rows older
-- than min_age_days by age_column (outbox_events: 400 days on recorded_at). Updates and truncates always fail.
create or replace function platform.forbid_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_age_days int;
  v_age timestamptz;
begin
  if tg_op = 'DELETE' and tg_nargs >= 1 and tg_argv[0] = 'retention_deletable'
     and current_user = 'app_retention' then
    if tg_nargs >= 3 then
      v_age_days := tg_argv[1]::int;
      execute format('select ($1).%I', tg_argv[2]) into v_age using old;
      if v_age is null or v_age > pg_catalog.now() - pg_catalog.make_interval(days => v_age_days) then
        raise exception 'APPEND_ONLY_VIOLATION: %.% row is younger than % days', tg_table_schema, tg_table_name, v_age_days
          using errcode = 'restrict_violation';
      end if;
    end if;
    return old;
  end if;
  raise exception 'APPEND_ONLY_VIOLATION: % on %.% is not allowed', tg_op, tg_table_schema, tg_table_name
    using errcode = 'restrict_violation',
          hint = 'Append-only table: corrections are new rows (00 §8.2).';
end;
$$;
comment on function platform.forbid_mutation() is 'Raises APPEND_ONLY_VIOLATION on UPDATE, DELETE and TRUNCATE of append-only tables (00 §8.2).';

-- Audit columns of mutable tables (00 §6): created_at/created_by on insert; updated_at, updated_by and
-- lock_version (+1 when the command did not move it) on update. Optimistic concurrency stays in the
-- command's `where lock_version = $expected`.
create or replace function platform.set_audit_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.created_by := coalesce(new.created_by, app.uid());
    new.updated_at := new.created_at;
    new.updated_by := coalesce(new.updated_by, new.created_by);
    new.lock_version := coalesce(new.lock_version, 0);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := pg_catalog.now();
    new.updated_by := app.uid();
    if new.lock_version is not distinct from old.lock_version then
      new.lock_version := old.lock_version + 1;
    end if;
  end if;
  return new;
end;
$$;
comment on function platform.set_audit_columns() is 'Maintains created_*, updated_* and lock_version on mutable tables (00 §6, §8.5).';

-- ---------------------------------------------------------------------------------------------------------
-- 8. Privileges on the helpers
-- ---------------------------------------------------------------------------------------------------------
select platform.apply_schema_ownership('app');
select platform.apply_schema_ownership('platform');

do $exec$
declare r record;
begin
  for r in select p.oid::regprocedure as fn from pg_catalog.pg_proc p where p.pronamespace = 'app'::regnamespace loop
    perform platform.grant_helper_execute(r.fn);
  end loop;
end
$exec$;

-- supabase_auth_admin runs iam.custom_access_token_hook, which maps the user to the practitioner.
grant execute on function app.practitioner_id_for_user(uuid) to supabase_auth_admin;

-- Trigger functions run as the invoking role; nobody calls them directly.
revoke all on function platform.forbid_mutation() from public;
revoke all on function platform.set_audit_columns() from public;
