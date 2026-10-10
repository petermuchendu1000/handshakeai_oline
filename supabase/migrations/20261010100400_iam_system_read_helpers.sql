-- module: iam
-- class: expand
-- forward-fix: a faulty helper is replaced with `create or replace` in a later iam migration.
--
-- Narrow `security definer` read helpers for the cross-module queries of 10 §5.2 (37 §3 "a read helper over a
-- system-only table is a security definer function"), plus the step-up timestamp RequireRecentMfa needs.
--
-- Why definer: iam.ListEligibleStaff, iam.GetReportingLine and iam.ListDeclaredConflicts are called by other
-- modules' commands running as a *staff* actor whose own grants do not include `staff_access:read`
-- (19's letter and level decisions, 18's appeal assignment, 24's advocate exclusions). Under RLS those
-- callers would read an empty set, and an empty set is indistinguishable from "no conflict" — a silent
-- false negative in a commitment control (C16, Ops §0.5). The helpers therefore read as the schema owner and
-- return only the fields the contracts name: no notes, no justifications, no addresses.

-- 1. The step-up timestamp (35 R-081) -----------------------------------------------------------------------
-- `aal` alone cannot answer "was the two-step check recent enough": the moment the session reached aal2 is
-- needed. Nullable, and null means "never stepped up", so RequireRecentMfa fails closed.
alter table iam.session_contexts add column if not exists aal2_reached_at timestamptz;
comment on column iam.session_contexts.aal2_reached_at is 'When this session last reached aal2 (10 §5.2 RequireRecentMfa, 35 R-081).';
grant update (aal2_reached_at) on iam.session_contexts to writer_iam;
-- Re-tag the table so the new column carries a classification (00 §14; platform.pii_tags_complete).
select platform.tag_columns('iam.session_contexts', 'internal',
  '{"ip_city_region":"pii:indirect","device_label":"pii:indirect","device_sha256":"pii:indirect"}');

-- 2. iam.eligible_staff_rows ---------------------------------------------------------------------------------
create or replace function iam.eligible_staff_rows(
  p_role text default null,
  p_permission text default null,
  p_lab_org_id uuid default null,
  p_field_id uuid default null,
  p_subject_user_id uuid default null,
  p_subject_practitioner_id uuid default null,
  p_exclude_users uuid[] default '{}',
  p_exclude_teams text[] default '{}'
)
returns table (
  user_id uuid,
  staff_member_id uuid,
  display_name text,
  team text,
  is_external boolean,
  role_codes text[],
  field_ids uuid[],
  mfa_enrolled boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select sm.user_id, sm.id, sm.display_name, sm.team, sm.is_external,
         pg_catalog.array_agg(distinct r.code) as role_codes, sm.field_ids,
         (u.mfa_enrolled_at is not null) as mfa_enrolled
    from iam.staff_members sm
    join iam.users u on u.id = sm.user_id
    join iam.access_grants g on g.staff_member_id = sm.id
    join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
   where sm.status = 'active'
     and u.status in ('active', 'limited')
     -- Staff permissions never apply below aal2 (I-10-05): without a factor the grant can never be exercised.
     and u.mfa_enrolled_at is not null
     and not g.is_break_glass
     and g.starts_at <= pg_catalog.now() and g.expires_at > pg_catalog.now()
     and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
     and not exists (select 1 from iam.access_grants g2
                      where g2.supersedes_grant_id = g.id and g2.starts_at <= pg_catalog.now())
     and (p_role is null or r.code = p_role)
     and (p_permission is null
          or exists (select 1 from iam.role_permissions rp
                       join iam.permissions p on p.id = rp.permission_id
                      where rp.role_id = r.id and p.code = p_permission))
     and (p_lab_org_id is null or g.client_scope = 'all' or p_lab_org_id = any (g.client_lab_org_ids))
     and (p_field_id is null or g.field_scope = 'all' or p_field_id = any (g.field_ids))
     and sm.user_id <> all (coalesce(p_exclude_users, '{}'::uuid[]))
     and sm.team <> all (coalesce(p_exclude_teams, '{}'::text[]))
     and (p_subject_user_id is null or sm.user_id <> p_subject_user_id)
     and not exists (
           select 1 from iam.conflict_declarations cd
            where cd.user_id = sm.user_id
              -- In force: not ended by a later row, and not itself the row that ends one (10 §2.2).
              and cd.ends_declaration_id is null
              and not exists (select 1 from iam.conflict_declarations e where e.ends_declaration_id = cd.id)
              and ((cd.subject_type = 'lab_org' and cd.subject_id = p_lab_org_id)
                or (cd.subject_type = 'user' and cd.subject_id = p_subject_user_id)
                or (cd.subject_type = 'practitioner' and cd.subject_id = p_subject_practitioner_id)))
   group by sm.user_id, sm.id, sm.display_name, sm.team, sm.is_external, sm.field_ids, u.mfa_enrolled_at
   order by sm.display_name
$$;
comment on function iam.eligible_staff_rows(text, text, uuid, uuid, uuid, uuid, uuid[], text[]) is
  'Staff eligible for a role or permission in scope, with conflict and separation-of-duties exclusions (10 §5.2 ListEligibleStaff).';

-- 3. iam.reporting_line_rows ---------------------------------------------------------------------------------
create or replace function iam.reporting_line_rows(p_user_id uuid default null, p_staff_member_id uuid default null)
returns table (user_id uuid, staff_member_id uuid, manager_user_ids uuid[], manager_staff_member_ids uuid[])
language sql
stable
security definer
set search_path = ''
as $$
  with recursive seed as (
    select sm.id, sm.user_id
      from iam.staff_members sm
     where (p_staff_member_id is not null and sm.id = p_staff_member_id)
        or (p_staff_member_id is null and sm.user_id = p_user_id)
     limit 1
  ),
  chain as (
    select sm.manager_staff_member_id as id, 1 as depth
      from iam.staff_members sm join seed s on s.id = sm.id
     where sm.manager_staff_member_id is not null
    union all
    -- Bounded so a cycle from a bad manager_staff_member_id can never hang a conflict check.
    select sm.manager_staff_member_id, c.depth + 1
      from chain c join iam.staff_members sm on sm.id = c.id
     where sm.manager_staff_member_id is not null and c.depth < 10
  )
  select coalesce((select s.user_id from seed s), p_user_id) as user_id,
         (select s.id from seed s) as staff_member_id,
         coalesce((select pg_catalog.array_agg(sm.user_id order by c.depth)
                     from chain c join iam.staff_members sm on sm.id = c.id), '{}'::uuid[]) as manager_user_ids,
         coalesce((select pg_catalog.array_agg(c.id order by c.depth) from chain c), '{}'::uuid[]) as manager_staff_member_ids
$$;
comment on function iam.reporting_line_rows(uuid, uuid) is
  'Manager chain of a staff member, nearest first (10 §5.2 GetReportingLine, 35 R-085).';

-- 4. iam.declared_conflict_rows ------------------------------------------------------------------------------
-- Kinds and subjects only: the declarer's note never leaves 10 (10 §2.2 "never shown to the subject").
create or replace function iam.declared_conflict_rows(
  p_user_id uuid default null,
  p_practitioner_id uuid default null,
  p_subject_user_id uuid default null,
  p_subject_lab_org_id uuid default null
)
returns table (id uuid, user_id uuid, kind text, subject_type text, subject_id uuid, recorded_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select cd.id, cd.user_id, cd.kind, cd.subject_type, cd.subject_id, cd.recorded_at
    from iam.conflict_declarations cd
   where cd.ends_declaration_id is null
     and not exists (select 1 from iam.conflict_declarations e where e.ends_declaration_id = cd.id)
     and ((p_user_id is not null and cd.user_id = p_user_id)
       or (p_practitioner_id is not null and cd.subject_type = 'practitioner' and cd.subject_id = p_practitioner_id)
       or (p_subject_user_id is not null and cd.subject_type = 'user' and cd.subject_id = p_subject_user_id)
       or (p_subject_lab_org_id is not null and cd.subject_type = 'lab_org' and cd.subject_id = p_subject_lab_org_id))
   order by cd.recorded_at desc, cd.id
$$;
comment on function iam.declared_conflict_rows(uuid, uuid, uuid, uuid) is
  'Declarations still in force, by declarer or about a subject; kinds only (10 §5.2 ListDeclaredConflicts, 35 R-085).';

-- Forced RLS applies to owners too, so the definer functions need their own owner select policies and grants.
grant select on iam.staff_members, iam.access_grants, iam.access_grant_revocations, iam.roles, iam.permissions,
                iam.role_permissions, iam.users, iam.conflict_declarations to iam_owner;
create policy staff_members__select__helper on iam.staff_members for select to iam_owner using (true);
create policy access_grants__select__helper on iam.access_grants for select to iam_owner using (true);
create policy access_grant_revocations__select__helper on iam.access_grant_revocations for select to iam_owner using (true);
create policy roles__select__helper on iam.roles for select to iam_owner using (true);
create policy permissions__select__helper on iam.permissions for select to iam_owner using (true);
create policy role_permissions__select__helper on iam.role_permissions for select to iam_owner using (true);
create policy users__select__helper on iam.users for select to iam_owner using (true);
create policy conflict_declarations__select__helper on iam.conflict_declarations for select to iam_owner using (true);

select platform.apply_schema_ownership('iam');

revoke all on function iam.eligible_staff_rows(text, text, uuid, uuid, uuid, uuid, uuid[], text[]) from public;
revoke all on function iam.reporting_line_rows(uuid, uuid) from public;
revoke all on function iam.declared_conflict_rows(uuid, uuid, uuid, uuid) from public;
grant execute on function iam.eligible_staff_rows(text, text, uuid, uuid, uuid, uuid, uuid[], text[]) to app_system, authenticated, writer_iam;
grant execute on function iam.reporting_line_rows(uuid, uuid) to app_system, authenticated, writer_iam;
grant execute on function iam.declared_conflict_rows(uuid, uuid, uuid, uuid) to app_system, authenticated, writer_iam;
