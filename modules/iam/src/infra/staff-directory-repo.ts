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
 * The facts behind `iam.CheckPermission` (10 §5.2), read through the narrow `security definer` helper
 * `iam.permission_check` (`20261011100000_iam_permission_check_helper.sql`).
 *
 * Why a helper and not a query here: the two facts that separate "you do not have this permission" from "you
 * have it, but not for this project" live in `iam.lab_membership_projects` and `iam.lab_access_policies`, and
 * neither is readable by an ordinary lab member — both policies ask for `members:read`, which is exactly the
 * sort of permission a caller may be asking about. Read as the actor those rows come back empty and the answer
 * would be a confident wrong one.
 *
 * `allowed` is `app.staff_can` / `app.has_lab_permission` itself, so this can never drift from RLS. Everything
 * returned is a boolean about the **caller's own** access: no role code, no grant id, no other person's data
 * (principle 4).
 */
export interface PermissionProbe {
  readonly allowed: boolean;
  readonly permissionHeld: boolean;
  readonly clientScopeCovers: boolean;
  readonly fieldScopeCovers: boolean;
  readonly projectScopeCovers: boolean;
  readonly assuranceSatisfied: boolean;
  readonly tenantMatches: boolean;
}

export async function probePermission(
  tx: DbTransaction,
  args: { readonly permission: string; readonly labOrgId: string | null; readonly fieldId: string | null; readonly projectId: string | null },
): Promise<PermissionProbe> {
  const rows = await sqlOf(tx)<
    {
      allowed: boolean;
      permission_held: boolean;
      client_scope_covers: boolean;
      field_scope_covers: boolean;
      project_scope_covers: boolean;
      assurance_satisfied: boolean;
      tenant_matches: boolean;
    }[]
  >`select * from iam.permission_check(${args.permission}, ${args.labOrgId}, ${args.fieldId}, ${args.projectId})`;
  const r = rows[0];
  // A helper that answered nothing is "no", never "yes": fail closed (AP11).
  return {
    allowed: r?.allowed === true,
    permissionHeld: r?.permission_held === true,
    clientScopeCovers: r?.client_scope_covers === true,
    fieldScopeCovers: r?.field_scope_covers === true,
    projectScopeCovers: r?.project_scope_covers === true,
    assuranceSatisfied: r?.assurance_satisfied === true,
    tenantMatches: r?.tenant_matches === true,
  };
}
