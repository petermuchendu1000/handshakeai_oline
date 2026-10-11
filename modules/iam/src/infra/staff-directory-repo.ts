/**
 * SQL behind the staff-facing system queries (10 §5.2): `ListEligibleStaff`, `ListStaffWithRole`,
 * `GetReportingLine`, `ListDeclaredConflicts`.
 *
 * All four read through the narrow `security definer` helpers installed by
 * `20261010100400_iam_system_read_helpers.sql` (37 §3), because the callers are other modules' commands
 * running as a *staff* actor whose own grants do not include `staff_access:read` (19's letter and level
 * decisions, 18's appeal assignment, 24's advocate exclusions). Under RLS those callers would read an empty
 * set, and an empty set is indistinguishable from "no conflict" — a silent false negative in a commitment
 * control (C16, Ops §0.5). The helpers return only the fields the contracts name: no notes, no addresses.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface EligibleStaffRow {
  readonly userId: string;
  readonly staffMemberId: string;
  readonly displayName: string;
  readonly team: string;
  readonly isExternal: boolean;
  readonly roleCodes: readonly string[];
  readonly fieldIds: readonly string[];
  readonly mfaEnrolled: boolean;
}

export interface EligibleStaffFilter {
  readonly role?: string | undefined;
  readonly permission?: string | undefined;
  readonly labOrgId?: string | null | undefined;
  readonly fieldId?: string | null | undefined;
  readonly subjectUserId?: string | null | undefined;
  readonly subjectPractitionerId?: string | null | undefined;
  readonly excludeUserIds?: readonly string[] | undefined;
  readonly excludeTeams?: readonly string[] | undefined;
}

export async function listEligibleStaff(tx: DbTransaction, f: EligibleStaffFilter): Promise<EligibleStaffRow[]> {
  const rows = await sqlOf(tx)<
    { user_id: string; staff_member_id: string; display_name: string; team: string; is_external: boolean; role_codes: string[]; field_ids: string[]; mfa_enrolled: boolean }[]
  >`
    select * from iam.eligible_staff_rows(
      ${f.role ?? null}, ${f.permission ?? null}, ${f.labOrgId ?? null}, ${f.fieldId ?? null},
      ${f.subjectUserId ?? null}, ${f.subjectPractitionerId ?? null},
      ${[...(f.excludeUserIds ?? [])]}::uuid[], ${[...(f.excludeTeams ?? [])]}::text[])`;
  return rows.map((r) => ({
    userId: r.user_id,
    staffMemberId: r.staff_member_id,
    displayName: r.display_name,
    team: r.team,
    isExternal: r.is_external,
    roleCodes: r.role_codes,
    fieldIds: r.field_ids,
    mfaEnrolled: r.mfa_enrolled,
  }));
}

export interface ReportingLineRow {
  readonly userId: string;
  readonly staffMemberId: string | null;
  readonly managerUserIds: readonly string[];
  readonly managerStaffMemberIds: readonly string[];
}

/** The manager chain of a staff member, nearest first (10 §5.2, `35` R-085). */
export async function readReportingLine(
  tx: DbTransaction,
  by: { readonly userId?: string | undefined; readonly staffMemberId?: string | undefined },
): Promise<ReportingLineRow | null> {
  const rows = await sqlOf(tx)<{ user_id: string | null; staff_member_id: string | null; manager_user_ids: string[]; manager_staff_member_ids: string[] }[]>`
    select * from iam.reporting_line_rows(${by.userId ?? null}, ${by.staffMemberId ?? null})`;
  const r = rows[0];
  if (!r || r.user_id === null) return null;
  return {
    userId: r.user_id,
    staffMemberId: r.staff_member_id,
    managerUserIds: r.manager_user_ids,
    managerStaffMemberIds: r.manager_staff_member_ids,
  };
}

export interface DeclaredConflictRow {
  readonly declarationId: string;
  readonly userId: string;
  readonly kind: 'personal' | 'financial' | 'employment' | 'other';
  readonly subjectType: 'user' | 'practitioner' | 'lab_org';
  readonly subjectUserId: string | null;
  readonly subjectPractitionerId: string | null;
  readonly subjectLabOrgId: string | null;
  readonly declaredAt: string;
}

/** Declarations still in force, by declarer or about a subject; kinds only (`35` R-085). */
export async function listDeclaredConflicts(
  tx: DbTransaction,
  by: {
    readonly userId?: string | undefined;
    readonly practitionerId?: string | undefined;
    readonly subjectUserId?: string | undefined;
    readonly subjectLabOrgId?: string | undefined;
  },
): Promise<DeclaredConflictRow[]> {
  const rows = await sqlOf(tx)<
    { id: string; user_id: string; kind: DeclaredConflictRow['kind']; subject_type: DeclaredConflictRow['subjectType']; subject_id: string; recorded_at: Date }[]
  >`
    select * from iam.declared_conflict_rows(
      ${by.userId ?? null}, ${by.practitionerId ?? null}, ${by.subjectUserId ?? null}, ${by.subjectLabOrgId ?? null})`;
  return rows.map((r) => ({
    declarationId: r.id,
    userId: r.user_id,
    kind: r.kind,
    subjectType: r.subject_type,
    subjectUserId: r.subject_type === 'user' ? r.subject_id : null,
    subjectPractitionerId: r.subject_type === 'practitioner' ? r.subject_id : null,
    subjectLabOrgId: r.subject_type === 'lab_org' ? r.subject_id : null,
    declaredAt: r.recorded_at.toISOString(),
  }));
}

/** Staff holding a role, optionally narrowed to a field qualification (19's A-12 deciders and assigners). */
export async function listStaffWithRole(
  tx: DbTransaction,
  role: string,
  fieldId: string | null,
): Promise<{ userId: string; staffMemberId: string; fieldIds: readonly string[] }[]> {
  const rows = await listEligibleStaff(tx, { role, fieldId });
  return rows.map((r) => ({ userId: r.userId, staffMemberId: r.staffMemberId, fieldIds: r.fieldIds }));
}

/** The moment this session last reached `aal2` (10 §5.2 RequireRecentMfa, `35` R-081); null = never. */
export async function readStepUpAt(tx: DbTransaction, sessionId: string): Promise<{ aal: 'aal1' | 'aal2'; aal2ReachedAt: string | null } | null> {
  const rows = await sqlOf(tx)<{ aal: 'aal1' | 'aal2'; aal2_reached_at: Date | null }[]>`
    select sc.aal, sc.aal2_reached_at from iam.session_contexts sc where sc.session_id = ${sessionId}`;
  const r = rows[0];
  if (!r) return null;
  return { aal: r.aal, aal2ReachedAt: r.aal2_reached_at === null ? null : r.aal2_reached_at.toISOString() };
}

/**
 * The facts behind `iam.CheckPermission` (10 §5.2), for the **caller's own** access only and as booleans only:
 * does a live grant or membership carry this permission at all, does its scope reach the tenant, field or
 * project asked about, and is the assurance level this permission needs the one the session has.
 *
 * `allowed` is not computed here. The two `app.*` helpers answer that, in the same statement, so the query and
 * the RLS policies can never disagree (`CheckPermission` "evaluates the same rules as the RLS helpers").
 *
 * No role code, no grant id and no other person's data leaves this function (principle 4).
 */
export interface PermissionProbe {
  readonly allowed: boolean;
  readonly permissionHeld: boolean;
  readonly clientScopeCovers: boolean;
  readonly fieldScopeCovers: boolean;
  readonly assuranceSatisfied: boolean;
}

export async function probeStaffPermission(
  tx: DbTransaction,
  args: { readonly permission: string; readonly labOrgId: string | null; readonly fieldId: string | null },
): Promise<PermissionProbe> {
  const rows = await sqlOf(tx)<
    { allowed: boolean; permission_held: boolean; client_scope_covers: boolean; field_scope_covers: boolean; assurance_satisfied: boolean }[]
  >`
    with live as (
      select g.client_scope, g.client_lab_org_ids, g.field_scope, g.field_ids
        from iam.staff_members sm
        join iam.access_grants g on g.staff_member_id = sm.id
        join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
        join iam.role_permissions rp on rp.role_id = r.id
        join iam.permissions p on p.id = rp.permission_id and p.code = ${args.permission}
       where sm.user_id = app.uid()
         and sm.status = 'active'
         and g.starts_at <= now()
         and g.expires_at > now()
         and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
         and not exists (select 1 from iam.access_grants g2 where g2.supersedes_grant_id = g.id and g2.starts_at <= now())
    )
    select app.staff_can(${args.permission}, ${args.labOrgId}, ${args.fieldId}) as allowed,
           exists (select 1 from live) as permission_held,
           exists (select 1 from live where ${args.labOrgId}::uuid is null or client_scope = 'all' or ${args.labOrgId}::uuid = any (client_lab_org_ids)) as client_scope_covers,
           exists (select 1 from live where ${args.fieldId}::uuid is null or field_scope = 'all' or ${args.fieldId}::uuid = any (field_ids)) as field_scope_covers,
           -- Every staff session needs the second step (35 R-080): there is no staff permission at aal1.
           (app.aal() = 'aal2') as assurance_satisfied`;
  const r = rows[0];
  return {
    allowed: r?.allowed === true,
    permissionHeld: r?.permission_held === true,
    clientScopeCovers: r?.client_scope_covers === true,
    fieldScopeCovers: r?.field_scope_covers === true,
    assuranceSatisfied: r?.assurance_satisfied === true,
  };
}

export interface LabPermissionProbe {
  readonly allowed: boolean;
  readonly permissionHeld: boolean;
  readonly projectScopeCovers: boolean;
  readonly assuranceSatisfied: boolean;
}

export async function probeLabPermission(
  tx: DbTransaction,
  args: { readonly permission: string; readonly labOrgId: string; readonly projectId: string | null },
): Promise<LabPermissionProbe> {
  const rows = await sqlOf(tx)<
    { allowed: boolean; permission_held: boolean; project_scope_covers: boolean; assurance_satisfied: boolean }[]
  >`
    with live as (
      select m.id, m.project_scope, (r.requires_mfa or coalesce(p.mfa_required_all, false) or ${args.permission} = 'content:read') as needs_aal2
        from iam.lab_memberships m
        join iam.roles r on r.id = m.role_id and r.status = 'active' and r.actor_kind = 'lab_member'
        join iam.role_permissions rp on rp.role_id = r.id
        join iam.permissions perm on perm.id = rp.permission_id and perm.code = ${args.permission}
        left join iam.lab_access_policies p on p.lab_org_id = m.lab_org_id
       where m.lab_org_id = ${args.labOrgId}
         and m.user_id = app.uid()
         and m.status = 'active'
         and (m.expires_at is null or m.expires_at > now())
    )
    select app.has_lab_permission(${args.labOrgId}, ${args.permission}, ${args.projectId}) as allowed,
           exists (select 1 from live) as permission_held,
           exists (
             select 1 from live l
              where l.project_scope = 'all'
                 or (${args.projectId}::uuid is not null
                     and exists (select 1 from iam.lab_membership_projects mp
                                  where mp.lab_org_id = ${args.labOrgId} and mp.membership_id = l.id and mp.project_id = ${args.projectId}::uuid))
           ) as project_scope_covers,
           exists (select 1 from live l where not l.needs_aal2 or app.aal() = 'aal2') as assurance_satisfied`;
  const r = rows[0];
  return {
    allowed: r?.allowed === true,
    permissionHeld: r?.permission_held === true,
    projectScopeCovers: r?.project_scope_covers === true,
    assuranceSatisfied: r?.assurance_satisfied === true,
  };
}
