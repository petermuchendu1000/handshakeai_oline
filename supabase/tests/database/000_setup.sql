-- pgTAP test harness (33 §6.5). Applied WITHOUT a wrapping transaction so the `tests` schema persists for the
-- run; it exists only in local and CI databases, never in staging or production. Every per-table test file
-- runs inside `begin … rollback`, so fixtures never leak between files.
--
-- Actor switches mirror db.withActor (00 §5.2): `set local role` plus `request.jwt.claims` with actor_kind,
-- sub/user_id, practitioner_id, session_id and aal. Fixtures use fictional canary values only (33 §3.5).

create extension if not exists pgtap with schema extensions;

drop schema if exists tests cascade;
create schema tests;
grant usage on schema tests to public;

select plan(1);

-- ---------------------------------------------------------------------------------------------------------
-- Registry of fixture actors created in the current transaction
-- ---------------------------------------------------------------------------------------------------------
create table tests.actors (
  user_id uuid primary key,
  kind text not null,                 -- practitioner | lab_member | staff
  practitioner_id uuid,
  staff_member_id uuid,
  lab_org_id uuid,
  role_code text,
  label text
);
grant select on tests.actors to public;

-- ---------------------------------------------------------------------------------------------------------
-- Users and sessions
-- ---------------------------------------------------------------------------------------------------------
create or replace function tests.make_user(p_host text, p_label text default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
  v_tag text := upper(substr(replace(v_id::text, '-', ''), 1, 4));
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'canary-' || lower(v_tag) || '-' || substr(v_id::text, 1, 8) || '@example.test', now(), now(), now());
  insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at)
  values (v_id, p_host, now(), now());
  insert into iam.contact_points (user_id, kind, value_normalised, value_sha256, is_primary, status, verified_at, verified_via)
  values (v_id, 'email', 'canary-' || lower(v_tag) || '@example.test',
          encode(extensions.digest('canary-' || v_id::text, 'sha256'), 'hex'), true, 'verified', now(), 'email_code');
  return v_id;
end;
$$;

-- A live session context for (user, actor kind); reused when one exists.
create or replace function tests.ensure_session(p_user_id uuid, p_actor_kind text, p_lab_org_id uuid default null,
                                                p_aal text default 'aal1')
returns uuid
language plpgsql
as $$
declare
  v_session uuid;
  v_host text := case p_actor_kind when 'practitioner' then 'app' when 'lab_member' then 'labs' else 'ops' end;
begin
  select sc.session_id into v_session from iam.session_contexts sc
   where sc.user_id = p_user_id and sc.actor_kind = p_actor_kind and sc.revoked_at is null
     and sc.lab_org_id is not distinct from p_lab_org_id
   limit 1;
  if v_session is null then
    v_session := gen_random_uuid();
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, lab_org_id, auth_method, aal, last_seen_at,
                                      idle_expires_at, absolute_expires_at)
    values (v_session, p_user_id, p_actor_kind, v_host, p_lab_org_id, 'email_code', p_aal, now(),
            now() + interval '12 hours', now() + interval '30 days');
  end if;
  return v_session;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Tenants, practitioners and staff (33 §6.5)
-- ---------------------------------------------------------------------------------------------------------

-- A lab org with one active member per lab role; returns lab_org_id. labs.lab_orgs lands in M5, so the tenant
-- is an id that every tenant-scoped table carries.
create or replace function tests.make_tenant(p_name text)
returns uuid
language plpgsql
as $$
declare
  v_lab uuid := gen_random_uuid();
  v_role record;
  v_user uuid;
  v_membership uuid;
begin
  insert into iam.lab_access_policies (lab_org_id) values (v_lab);
  for v_role in select r.id, r.code from iam.roles r where r.actor_kind = 'lab_member' order by r.code loop
    v_user := tests.make_user('labs', p_name || ':' || v_role.code);
    insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
    values (v_lab, v_user, v_role.id, 'all', 'active', now())
    returning id into v_membership;
    insert into tests.actors (user_id, kind, lab_org_id, role_code, label)
    values (v_user, 'lab_member', v_lab, v_role.code, p_name);
  end loop;
  return v_lab;
end;
$$;

create or replace function tests.lab_member(p_lab_org_id uuid, p_role_code text)
returns uuid
language sql
stable
as $$
  select a.user_id from tests.actors a where a.lab_org_id = p_lab_org_id and a.role_code = p_role_code limit 1;
$$;

create or replace function tests.lab_admin(p_lab_org_id uuid)
returns uuid
language sql
stable
as $$ select tests.lab_member(p_lab_org_id, 'lab_admin'); $$;

create or replace function tests.make_practitioner(p_level text default 'practitioner')
returns uuid
language plpgsql
as $$
declare
  v_user uuid := tests.make_user('app', 'practitioner:' || p_level);
  v_id uuid;
begin
  update iam.users set actor_kinds_held = array['practitioner'] where id = v_user;
  insert into profile.practitioners (user_id, professional_name)
  values (v_user, 'CANARY-NAME-' || upper(substr(replace(v_user::text, '-', ''), 1, 4)))
  returning id into v_id;
  insert into tests.actors (user_id, kind, practitioner_id, label) values (v_user, 'practitioner', v_id, p_level);
  return v_id;
end;
$$;

-- Staff user with one expiring grant per role. client_scope / field_scope null means `all`.
create or replace function tests.make_staff(p_roles text[], p_client_scope uuid[] default null, p_field_scope uuid[] default null)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := tests.make_user('ops', 'staff');
  v_staff uuid;
  v_role text;
begin
  update iam.users set actor_kinds_held = array['staff'] where id = v_user;
  insert into iam.staff_members (user_id, display_name, team, status, started_on)
  values (v_user, 'CANARY-STAFF-' || upper(substr(replace(v_user::text, '-', ''), 1, 4)), 'security', 'active', current_date)
  returning id into v_staff;
  foreach v_role in array coalesce(p_roles, '{}') loop
    insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids,
                                   starts_at, expires_at, decision_record_id, recorded_by)
    select v_staff, r.id,
           case when p_client_scope is null then 'all' else 'listed' end, coalesce(p_client_scope, '{}'),
           case when p_field_scope is null then 'all' else 'listed' end, coalesce(p_field_scope, '{}'),
           now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), v_user
      from iam.roles r where r.code = v_role;
    if not found then
      raise exception 'tests.make_staff: unknown role %', v_role;
    end if;
  end loop;
  insert into tests.actors (user_id, kind, staff_member_id, label) values (v_user, 'staff', v_staff, array_to_string(p_roles, ','));
  return v_user;
end;
$$;

create or replace function tests.staff_member_id(p_user_id uuid)
returns uuid
language sql
stable
as $$ select a.staff_member_id from tests.actors a where a.user_id = p_user_id; $$;

create or replace function tests.practitioner_user(p_practitioner_id uuid)
returns uuid
language sql
stable
as $$ select p.user_id from profile.practitioners p where p.id = p_practitioner_id; $$;

-- ---------------------------------------------------------------------------------------------------------
-- Actor switches (00 §5.2)
-- ---------------------------------------------------------------------------------------------------------
create or replace function tests.set_claims(p_claims jsonb)
returns void
language sql
as $$ select set_config('request.jwt.claims', coalesce(p_claims, '{}'::jsonb)::text, true); $$;

create or replace function tests.reset_actor()
returns void
language sql
as $$
  select set_config('role', 'none', true);
  select set_config('request.jwt.claims', '', true);
  select set_config('request.project_id', '', true);
$$;

create or replace function tests.act_as_practitioner(p_practitioner_id uuid, p_aal text default 'aal1')
returns void
language plpgsql
as $$
declare
  v_user uuid;
  v_session uuid;
begin
  perform tests.reset_actor();
  select p.user_id into v_user from profile.practitioners p where p.id = p_practitioner_id;
  v_session := tests.ensure_session(v_user, 'practitioner', null, p_aal);
  perform tests.set_claims(jsonb_build_object('sub', v_user, 'user_id', v_user, 'role', 'authenticated',
    'actor_kind', 'practitioner', 'practitioner_id', p_practitioner_id, 'session_id', v_session, 'aal', p_aal));
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function tests.act_as_lab(p_user_id uuid, p_lab_org_id uuid, p_aal text default 'aal2')
returns void
language plpgsql
as $$
declare
  v_session uuid;
begin
  perform tests.reset_actor();
  v_session := tests.ensure_session(p_user_id, 'lab_member', p_lab_org_id, p_aal);
  perform tests.set_claims(jsonb_build_object('sub', p_user_id, 'user_id', p_user_id, 'role', 'authenticated',
    'actor_kind', 'lab_member', 'session_id', v_session, 'aal', p_aal));
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function tests.act_as_staff(p_user_id uuid, p_aal text default 'aal2')
returns void
language plpgsql
as $$
declare
  v_session uuid;
begin
  perform tests.reset_actor();
  v_session := tests.ensure_session(p_user_id, 'staff', null, p_aal);
  perform tests.set_claims(jsonb_build_object('sub', p_user_id, 'user_id', p_user_id, 'role', 'authenticated',
    'actor_kind', 'staff', 'session_id', v_session, 'aal', p_aal));
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function tests.act_as_anon()
returns void
language plpgsql
as $$
begin
  perform tests.reset_actor();
  perform tests.set_claims(jsonb_build_object('role', 'anon'));
  perform set_config('role', 'anon', true);
end;
$$;

-- Writer roles keep the current claims (a command runs after domain authorisation, 00 §5.2).
create or replace function tests.act_as_writer(p_schema text)
returns void
language plpgsql
as $$
begin
  perform set_config('role', 'writer_' || p_schema, true);
end;
$$;

create or replace function tests.act_as_system()
returns void
language plpgsql
as $$
begin
  perform tests.reset_actor();
  perform tests.set_claims(jsonb_build_object('actor_kind', 'system'));
  perform set_config('role', 'app_system', true);
end;
$$;

create or replace function tests.act_as_retention()
returns void
language plpgsql
as $$
begin
  perform tests.reset_actor();
  perform tests.set_claims(jsonb_build_object('actor_kind', 'system'));
  perform set_config('role', 'app_retention', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Generic assertions
-- ---------------------------------------------------------------------------------------------------------

-- Number of rows of a table visible to the current actor (runs as the current role).
create or replace function tests.visible_count(p_table regclass, p_where text default 'true')
returns int
language plpgsql
as $$
declare
  v int;
begin
  execute format('select count(*)::int from %s where %s', p_table, p_where) into v;
  return v;
end;
$$;

-- True when the statement raises (any error); runs as the current role in a subtransaction.
create or replace function tests.raises(p_sql text)
returns boolean
language plpgsql
as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end;
$$;

-- SQLSTATE raised by the statement, or null when it succeeds.
create or replace function tests.sqlstate_of(p_sql text)
returns text
language plpgsql
as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end;
$$;

-- Update, delete and truncate fail for every role with APPEND_ONLY_VIOLATION or a privilege error
-- (00 §8.2 item 5, 31 §8.2 M11). Needs at least one row in the table. Emits three assertions.
-- Retention-deletable tables (00 §8.1) let app_retention delete; that role is excluded from the delete check.
create or replace function tests.assert_append_only(p_table regclass)
returns setof text
language plpgsql
as $$
declare
  v_roles text[] := array['authenticated','anon','app_system','app_retention','service_role','postgres'];
  v_role text;
  v_col text;
  v_ok_update boolean := true;
  v_ok_delete boolean := true;
  v_failures text[] := '{}';
  v_name text := replace(p_table::text, '"', '');
  v_retention_deletable boolean;
  v_rows int;
begin
  execute format('select count(*)::int from %s', p_table) into v_rows;
  if v_rows = 0 then
    raise exception 'tests.assert_append_only(%): needs at least one row', p_table;
  end if;
  v_roles := array['authenticated','anon','app_system','app_retention','service_role','postgres']
             || array(select 'writer_' || n from unnest(array['iam','profile','vetting','labs','staffing','work',
                     'quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform']) n);
  select a.attname into v_col from pg_attribute a
   where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped order by a.attnum limit 1;
  select exists (select 1 from pg_trigger t where t.tgrelid = p_table and t.tgname like '%append_only'
                    and encode(t.tgargs, 'escape') like 'retention_deletable%') into v_retention_deletable;

  foreach v_role in array v_roles loop
    perform tests.reset_actor();
    perform set_config('role', v_role, true);
    if not tests.raises(format('update %s set %I = %I', p_table, v_col, v_col)) then
      v_ok_update := false; v_failures := v_failures || ('update as ' || v_role);
    end if;
    if not (v_retention_deletable and v_role = 'app_retention') then
      if not tests.raises(format('delete from %s', p_table)) then
        v_ok_delete := false; v_failures := v_failures || ('delete as ' || v_role);
      end if;
    end if;
  end loop;
  perform tests.reset_actor();
  return next ok(v_ok_update, v_name || '.append_only.update_rejected_all_roles');
  return next ok(v_ok_delete, v_name || '.append_only.delete_rejected_all_roles');
  return next ok(tests.raises(format('truncate %s', p_table)), v_name || '.append_only.truncate_rejected');
  if array_length(v_failures, 1) > 0 then
    return next diag('allowed: ' || array_to_string(v_failures, ', '));
  end if;
end;
$$;

-- Cross-tenant denial (30 §5.3, 33 §6.5): as a full-permission member of the foreign tenant, no row of the
-- own tenant is visible and a write carrying the own tenant's lab_org_id fails; the same for a staff user whose
-- grant scope excludes the own tenant. Emits sec.cross_tenant_select_* and sec.cross_tenant_write_*.
create or replace function tests.assert_cross_tenant_denied(p_table regclass, p_own_lab uuid, p_foreign_lab uuid,
                                                            p_insert_sql text default null)
returns setof text
language plpgsql
as $$
declare
  v_name text := replace(replace(p_table::text, '"', ''), '.', '_');
  v_own_rows int;
  v_visible int;
  v_staff uuid;
  v_staff_visible int;
  v_write_denied boolean;
begin
  perform tests.reset_actor();
  execute format('select count(*)::int from %s where lab_org_id = %L', p_table, p_own_lab) into v_own_rows;
  v_staff := tests.make_staff(array['security_admin','support_agent','data_owner','legal_approver'], array[p_foreign_lab]);

  perform tests.act_as_lab(tests.lab_admin(p_foreign_lab), p_foreign_lab, 'aal2');
  execute format('select count(*)::int from %s where lab_org_id = %L', p_table, p_own_lab) into v_visible;
  v_write_denied := tests.raises(coalesce(p_insert_sql,
    format('insert into %s (lab_org_id) values (%L)', p_table, p_own_lab)));
  perform tests.act_as_staff(v_staff);
  execute format('select count(*)::int from %s where lab_org_id = %L', p_table, p_own_lab) into v_staff_visible;
  perform tests.reset_actor();

  return next ok(v_own_rows > 0, 'sec.cross_tenant_fixture_' || v_name || ' (own tenant has rows)');
  return next is(v_visible, 0, 'sec.cross_tenant_select_' || v_name);
  return next ok(v_write_denied, 'sec.cross_tenant_write_' || v_name);
  return next is(v_staff_visible, 0, 'sec.cross_tenant_select_staff_out_of_scope_' || v_name);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Module fixtures
-- ---------------------------------------------------------------------------------------------------------

-- A business calendar with weekends and the given holidays (2026–2028 covered so arithmetic never fails closed).
create or replace function tests.make_calendar(p_code text default 'GB-TST', p_time_zone text default 'Europe/London')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into platform.business_calendars (code, name, time_zone, status)
  values (p_code, 'Test calendar ' || p_code, p_time_zone, 'active')
  returning id into v_id;
  insert into platform.business_calendar_holidays (calendar_id, holiday_on, name, source)
  values (v_id, date '2026-12-25', 'Test holiday', 'tests'), (v_id, date '2027-01-01', 'Test holiday', 'tests'),
         (v_id, date '2028-01-03', 'Test holiday', 'tests'), (v_id, date '2025-12-25', 'Test holiday', 'tests');
  return v_id;
end;
$$;

-- An active, operational (no C-ID) clock definition owned by a module.
create or replace function tests.make_sla_definition(p_code text, p_owner_module text, p_unit text default 'business_days',
                                                     p_pause_reasons text[] default array['waiting_for_documents'],
                                                     p_extension_reasons text[] default array['agreed_extension'],
                                                     p_explicit_due boolean default false)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
    target_parameter_key, calendar_rule, allows_explicit_due_at, allowed_pause_reasons, allowed_extension_reasons,
    owner_module, effective_from)
  values (p_code, 1, 'active', 'Test clock ' || p_code, 'Test start', 'Test stop', p_unit,
    p_owner_module || '.test_target', 'contracting_entity', p_explicit_due, p_pause_reasons, p_extension_reasons,
    p_owner_module, now())
  returning id into v_id;
  return v_id;
end;
$$;

-- A file row with a valid prefix, inserted as the platform writer.
create or replace function tests.make_file(p_scope text, p_lab_org_id uuid default null, p_practitioner_id uuid default null,
                                           p_access_permission text default null, p_status text default 'available')
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
  v_bucket text := case p_scope when 'tenant' then 'item-content' when 'practitioner' then 'cv-documents'
                                when 'staff' then 'diligence' else 'public-assets' end;
  v_prefix text := case p_scope when 'tenant' then 't/' || p_lab_org_id when 'practitioner' then 'p/' || p_practitioner_id
                                when 'staff' then 's' else 'public' end;
begin
  insert into platform.files (id, bucket, object_path, path_scope, lab_org_id, practitioner_id, owner_module, owner_type,
    owner_id, classification, access_permission, declared_mime_type, max_size_bytes, status, scan_status)
  values (v_id, v_bucket, v_prefix || '/work/item/' || v_id || '/' || v_id || '.pdf', p_scope, p_lab_org_id,
    p_practitioner_id, 'work', 'item', gen_random_uuid(),
    case p_scope when 'public' then 'public' when 'staff' then 'internal' when 'tenant' then 'tenant_confidential' else 'pii_indirect' end,
    coalesce(p_access_permission, case when p_scope in ('tenant','staff') then 'content:read' end),
    'application/pdf', 1048576, p_status, case when p_status = 'available' then 'clean' else 'pending' end);
  return v_id;
end;
$$;

-- An outbox event appended through the kernel as a module writer.
create or replace function tests.append_event(p_module text default 'iam', p_tenant uuid default null,
                                              p_subject_practitioner uuid default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  perform set_config('role', 'writer_' || p_module, true);
  v_id := platform.append_outbox(p_module || '.test_aggregate.happened', 1, 'test', 'test_aggregate', gen_random_uuid(),
    'system', gen_random_uuid(), '{"ok": true}'::jsonb, 'none', null, null, p_module || '.test_job',
    p_tenant, p_subject_practitioner);
  perform set_config('role', 'none', true);
  return v_id;
end;
$$;

-- An audit row recorded through the kernel as the platform writer.
create or replace function tests.record_audit(p_lab_org_id uuid default null, p_actor_kind text default 'staff',
                                              p_subject_user_id uuid default null, p_action text default 'view')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  perform set_config('role', 'writer_platform', true);
  v_id := platform.record_audit(p_action, 'item', gen_random_uuid(), p_actor_kind, gen_random_uuid(),
    p_lab_org_id => p_lab_org_id, p_subject_user_id => p_subject_user_id);
  perform set_config('role', 'none', true);
  return v_id;
end;
$$;

grant execute on all functions in schema tests to public;
grant select on all tables in schema tests to public;
grant insert on tests.actors to public;

select pass('tests.setup');
select * from finish();
