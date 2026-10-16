-- module: iam
-- class: expand
-- forward-fix: a faulty helper is replaced with `create or replace` in a later iam migration.
--
-- `iam.permission_check` — the facts behind `iam.CheckPermission` (10 §5.2). The query
-- (`modules/iam/src/queries/check-permission.ts`) is two halves: `allowed` is the RLS helper's own answer, and
-- the missing requirement is named by the pure `permissionGap` in `modules/iam/src/domain/permission.ts`. This
-- function supplies both halves' inputs and decides neither rule.
--
-- Why a definer and not a query in the module: the two facts that separate "you do not have this permission"
-- from "you have it, but not for this project" live in `iam.lab_membership_projects` and
-- `iam.lab_access_policies`, and neither is readable by an ordinary lab member — both policies ask for
-- `members:read` (10 §6.2; `20261008100100_iam_identity_access.sql`), which is exactly the sort of permission a
-- caller may be asking about. Read as the actor those rows come back empty and the answer would be a confident
-- wrong one: "not your permission" for what is really one project out of scope. Same shape as
-- `iam.lab_member_mfa_required` (`20261010100900`).
--
-- Why it is safe to read as the owner: everything returned is a **boolean about the caller's own access**. No
-- role code, no grant id, no tenant name, no membership id, no other person's anything (CLAUDE.md principle 4,
-- `35` R-085). Each boolean is a fact the session's own behaviour already reveals — whether its next write
-- succeeds — so nothing is disclosed that the caller could not learn by trying.
--
-- `allowed` **calls** `app.staff_can` / `app.has_lab_permission` rather than re-deriving them, so this can
-- never drift from the policies that decide the write (`20261008100000_platform_foundation.sql` lines 692 and
-- 730). The six sub-facts mirror one clause each of those two functions, named below with the line each comes
-- from, and each is "no constraint satisfied" → true where the clause does not apply to this actor kind, which
-- is the convention `PermissionFacts` documents.
--
-- Note where the module document and the SQL differ: 10 §5.2 and `PermissionFacts` say the project scope is
-- "true when no project was named", but `app.has_lab_permission` fails closed for a `selected`-scope member
-- with no project in context (foundation lines 752-776: "project-scoped members get nothing without a project
-- in context"). The SQL is the authority, so `project_scope_covers` is false in that case — otherwise a member
-- who asked without a project would be told the permission is not theirs when the project scope is what is
-- missing.
create or replace function iam.permission_check(
  p_permission text,
  p_lab_org_id uuid default null,
  p_field_id uuid default null,
  p_project_id uuid default null
)
returns table (
  allowed boolean,
  permission_held boolean,
  client_scope_covers boolean,
  field_scope_covers boolean,
  project_scope_covers boolean,
  assurance_satisfied boolean,
  tenant_matches boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := app.actor_kind();
  v_aal2 boolean := app.aal() = 'aal2';
  v_uid uuid := app.uid();
  v_tenant uuid;
  v_project uuid;
  v_setting text;
begin
  -- Fail closed, then fill in what is true (AP11): an unknown actor kind answers "no" to everything.
  allowed := false;
  permission_held := false;
  client_scope_covers := false;
  field_scope_covers := false;
  project_scope_covers := false;
  assurance_satisfied := false;
  tenant_matches := false;

  -- Argument validation at the top (30 §4.4.6). `app.staff_can` and `app.has_lab_permission` both refuse a
  -- null permission (foundation lines 700, 742); so does this.
  if p_permission is null or v_uid is null then
    return next;
    return;
  end if;

  if v_kind = 'staff' then
    -- The live grants of this staff member that carry the permission: grant liveness exactly as
    -- `app.staff_can` reads it (foundation lines 703-716) — started, unexpired, not revoked, not superseded,
    -- staff member active, role active and a staff role — with the two scope clauses (lines 717-718) left out,
    -- because each sub-fact is about one of them. Break-glass grants are live access and are counted, as
    -- `app.staff_can` counts them.
    with live as (
      select g.client_scope, g.client_lab_org_ids, g.field_scope, g.field_ids
        from iam.staff_members sm
        join iam.access_grants g on g.staff_member_id = sm.id
        join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
        join iam.role_permissions rp on rp.role_id = r.id
        join iam.permissions p on p.id = rp.permission_id and p.code = p_permission
       where sm.user_id = v_uid
         and sm.status = 'active'
         and g.starts_at <= pg_catalog.now()
         and g.expires_at > pg_catalog.now()
         and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
         and not exists (select 1 from iam.access_grants g2
                          where g2.supersedes_grant_id = g.id and g2.starts_at <= pg_catalog.now())
    )
    select
      -- permission_held: a live grant whose role carries the permission, ignoring assurance and scope.
      exists (select 1 from live),
      -- client_scope_covers: foundation line 717. A null tenant puts no constraint on the scope.
      (p_lab_org_id is null
        or exists (select 1 from live l where l.client_scope = 'all' or p_lab_org_id = any (l.client_lab_org_ids))),
      -- field_scope_covers: foundation line 718.
      (p_field_id is null
        or exists (select 1 from live l where l.field_scope = 'all' or p_field_id = any (l.field_ids)))
      into permission_held, client_scope_covers, field_scope_covers;
    -- Staff permissions never apply below aal2 (foundation line 700, I-10-05): that single clause is the whole
    -- of a staff caller's assurance requirement, and it is the one gap the person can close themselves.
    assurance_satisfied := v_aal2;
    -- Project scope is a lab-membership restriction (10 §2.2 `iam.lab_membership_projects`); a staff grant is
    -- scoped by client and field, so no project constraint applies and `app.staff_can` takes no project.
    project_scope_covers := true;
    -- Likewise a staff session has no tenant of its own: its reach over tenants *is* the client scope above.
    tenant_matches := true;
    allowed := app.staff_can(p_permission, p_lab_org_id, p_field_id);

  elsif v_kind = 'lab_member' then
    -- A lab session acts in exactly one tenant, `session_contexts.lab_org_id` (10 §4.3 step 5), and
    -- `app.has_lab_permission` refuses anything else (foundation lines 749-751). Asking about no tenant at all
    -- is the same refusal: a lab permission is always about one organisation (foundation lines 742-744).
    v_tenant := app.session_lab_org_id();
    tenant_matches := p_lab_org_id is not null and v_tenant is not distinct from p_lab_org_id;
    -- The project in context, resolved exactly as `app.has_lab_permission` resolves it (foundation lines
    -- 752-757): the argument, else the `request.project_id` setting when it is a well-formed uuid.
    v_project := p_project_id;
    if v_project is null then
      v_setting := pg_catalog.current_setting('request.project_id', true);
      if v_setting ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_project := v_setting::uuid;
      end if;
    end if;
    -- The caller's own membership of their own session tenant, and only that one: at most one row, by
    -- `uq_lab_memberships__lab_org_id__user_id` where `status <> 'removed'`. Facts about another tenant's
    -- membership list are never read, whatever tenant was asked about.
    select
      true,
      -- assurance_satisfied: foundation lines 769-770 — the role requires MFA, the organisation requires it of
      -- everyone, or the permission is `content:read` (35 R-080).
      (not (r.requires_mfa or coalesce(lap.mfa_required_all, false) or p_permission = 'content:read') or v_aal2),
      -- project_scope_covers: foundation lines 771-776. `selected` with no project in context covers nothing.
      (m.project_scope = 'all'
        or (v_project is not null
            and exists (select 1 from iam.lab_membership_projects mp
                         where mp.lab_org_id = m.lab_org_id
                           and mp.membership_id = m.id
                           and mp.project_id = v_project)))
      into permission_held, assurance_satisfied, project_scope_covers
      from iam.lab_memberships m
      join iam.roles r on r.id = m.role_id and r.status = 'active' and r.actor_kind = 'lab_member'
      join iam.role_permissions rp on rp.role_id = r.id
      join iam.permissions p on p.id = rp.permission_id and p.code = p_permission
      left join iam.lab_access_policies lap on lap.lab_org_id = m.lab_org_id
     where m.lab_org_id = v_tenant
       and m.user_id = v_uid
       and m.status = 'active'
       and (m.expires_at is null or m.expires_at > pg_catalog.now())
     limit 1;
    if not found then
      -- No membership carries this permission: there is no role to ask about MFA and no scope to be outside
      -- of, so neither is reported as the gap. `permissionGap` then names the permission itself, which is the
      -- true answer (domain/permission.ts order).
      permission_held := false;
      assurance_satisfied := true;
      project_scope_covers := true;
    end if;
    -- Client and field scope are staff-grant columns (`iam.access_grants`); no such constraint applies here.
    client_scope_covers := true;
    field_scope_covers := true;
    allowed := app.has_lab_permission(p_lab_org_id, p_permission, p_project_id);
  end if;

  -- anonymous (including a revoked or expired session, 35 R-075), practitioner, api_key and system keep the
  -- fail-closed row: no role grants them a staff or lab permission, and the query names the actor kind as the
  -- gap without consulting any of these booleans.
  return next;
end;
$$;
comment on function iam.permission_check(text, uuid, uuid, uuid) is
  'CheckPermission probe (10 §5.2): allowed from app.staff_can / app.has_lab_permission plus one boolean per missing requirement, about the caller''s own access only.';

-- Owner select policy for the definer read. Every other table it reads already has one: `staff_members`,
-- `access_grants`, `access_grant_revocations`, `roles`, `permissions`, `role_permissions` from
-- `20261010100400_iam_system_read_helpers.sql`, `lab_memberships` and `lab_access_policies` from
-- `20261010100900_iam_lab_member_mfa_required.sql`. Forced RLS applies to owners too (37 §3).
grant select on iam.lab_membership_projects to iam_owner;
create policy lab_membership_projects__select__helper on iam.lab_membership_projects
  for select to iam_owner using (true);

select platform.apply_schema_ownership('iam');

revoke all on function iam.permission_check(text, uuid, uuid, uuid) from public;
-- `anon` too: `CheckPermission` authorises everyone, because an anonymous caller asking about their own access
-- must be told "sign in", not met with an error (check-permission.ts `authorize`). It answers them all false.
grant execute on function iam.permission_check(text, uuid, uuid, uuid) to anon, authenticated, app_system, writer_iam;
