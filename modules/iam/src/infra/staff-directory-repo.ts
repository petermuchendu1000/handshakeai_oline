/**
 * SQL behind the staff-facing system queries (10 §5.2): `ListEligibleStaff`, `ListStaffWithRole`,
 * `GetReportingLine`, `ListDeclaredConflicts`.
 *
 * `ListEligibleStaff` is the one other modules' two-person rules depend on (18's appeal assignment, 14's
 * approver check, 22's staff alerts, 24's advocate exclusions), so it is deliberately strict: an active staff
 * member, an **active, non-break-glass** grant of the role (break-glass access never makes someone an
 * eligible approver, `35` R-087), a role whose client and field scopes cover the arguments, and an account
 * that can reach `aal2` at all (C16, I-10-05: staff permissions never apply to an `aal1` session, so a person
 * with no enrolled factor can never exercise the grant).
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
  const role = f.role ?? null;
  const permission = f.permission ?? null;
  const labOrgId = f.labOrgId ?? null;
  const fieldId = f.fieldId ?? null;
  const excludeUsers = [...(f.excludeUserIds ?? [])];
  const excludeTeams = [...(f.excludeTeams ?? [])];
  // Subjects a declared conflict may be about: the lab org in scope, the user, the practitioner (Ops §0.5).
  const subjectUserId = f.subjectUserId ?? null;
  const subjectPractitionerId = f.subjectPractitionerId ?? null;

  const rows = await sqlOf(tx)<
    { user_id: string; id: string; display_name: string; team: string; is_external: boolean; role_codes: string[]; field_ids: string[]; mfa_enrolled: boolean }[]
  >`
    select sm.user_id, sm.id, sm.display_name, sm.team, sm.is_external,
           array_agg(distinct r.code) as role_codes, sm.field_ids,
           (u.mfa_enrolled_at is not null) as mfa_enrolled
      from iam.staff_members sm
      join iam.users u on u.id = sm.user_id
      join iam.access_grants g on g.staff_member_id = sm.id
      join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
     where sm.status = 'active'
       and u.status in ('active','limited')
       and u.mfa_enrolled_at is not null
       and not g.is_break_glass
       and g.starts_at <= now() and g.expires_at > now()
       and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
       and not exists (select 1 from iam.access_grants g2
                        where g2.supersedes_grant_id = g.id and g2.starts_at <= now())
       -- role or permission (a permission is held through the grant's role, 10 §2.2 role_permissions)
       and (${role}::text is null or r.code = ${role})
       and (${permission}::text is null
            or exists (select 1 from iam.role_permissions rp
                         join iam.permissions p on p.id = rp.permission_id
                        where rp.role_id = r.id and p.code = ${permission}))
       -- client scope covers the tenant in scope; field scope covers the field in scope (IAM.SCOPE_TOO_BROAD
       -- is enforced when the grant is made, so 'all' here is a legitimately broad grant)
       and (${labOrgId}::uuid is null or g.client_scope = 'all' or ${labOrgId}::uuid = any (g.client_lab_org_ids))
       and (${fieldId}::uuid is null or g.field_scope = 'all' or ${fieldId}::uuid = any (g.field_ids))
       -- separation of duties: the caller's exclusions, teams to avoid, and the person's own declarations
       and sm.user_id <> all (${excludeUsers}::uuid[])
       and sm.team <> all (${excludeTeams}::text[])
       and not exists (
             select 1 from iam.conflict_declarations cd
              where cd.user_id = sm.user_id
                and not exists (select 1 from iam.conflict_declarations e where e.ends_declaration_id = cd.id)
                and ((cd.subject_type = 'lab_org' and cd.subject_id = ${labOrgId}::uuid)
                  or (cd.subject_type = 'user' and cd.subject_id = ${subjectUserId}::uuid)
                  or (cd.subject_type = 'practitioner' and cd.subject_id = ${subjectPractitionerId}::uuid)))
       -- nobody decides about themselves (D-17, Ops §0.5)
       and (${subjectUserId}::uuid is null or sm.user_id <> ${subjectUserId}::uuid)
     group by sm.user_id, sm.id, sm.display_name, sm.team, sm.is_external, sm.field_ids, u.mfa_enrolled_at
     order by sm.display_name`;
  return rows.map((r) => ({
    userId: r.user_id,
    staffMemberId: r.id,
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

/**
 * The manager chain of a staff member, nearest first (10 §5.2, `35` R-085). The recursion is bounded so a
 * cycle introduced by a bad `manager_staff_member_id` can never hang a conflict check.
 */
export async function readReportingLine(
  tx: DbTransaction,
  by: { readonly userId?: string | undefined; readonly staffMemberId?: string | undefined },
): Promise<ReportingLineRow | null> {
  const userId = by.userId ?? null;
  const staffMemberId = by.staffMemberId ?? null;
  const rows = await sqlOf(tx)<{ user_id: string; staff_member_id: string | null; manager_user_ids: string[]; manager_staff_member_ids: string[] }[]>`
    with recursive start as (
      select sm.id, sm.user_id
        from iam.staff_members sm
       where (${staffMemberId}::uuid is not null and sm.id = ${staffMemberId}::uuid)
          or (${staffMemberId}::uuid is null and sm.user_id = ${userId}::uuid)
       limit 1
    ),
    chain as (
      select sm.manager_staff_member_id as id, 1 as depth
        from iam.staff_members sm join start s on s.id = sm.id
       where sm.manager_staff_member_id is not null
      union all
      select sm.manager_staff_member_id, c.depth + 1
        from chain c
        join iam.staff_members sm on sm.id = c.id
       where sm.manager_staff_member_id is not null and c.depth < 10
    )
    select coalesce((select user_id from start), ${userId}::uuid) as user_id,
           (select id from start) as staff_member_id,
           coalesce((select array_agg(sm.user_id order by c.depth) from chain c join iam.staff_members sm on sm.id = c.id), '{}') as manager_user_ids,
           coalesce((select array_agg(c.id order by c.depth) from chain c), '{}') as manager_staff_member_ids`;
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

/**
 * Declarations still in force (no later row ends them), either by a declarer or about a subject. Kinds only:
 * the note text never leaves 10 (`35` R-085; 10 §2.2 "never shown to the subject").
 */
export async function listDeclaredConflicts(
  tx: DbTransaction,
  by: {
    readonly userId?: string | undefined;
    readonly practitionerId?: string | undefined;
    readonly subjectUserId?: string | undefined;
    readonly subjectLabOrgId?: string | undefined;
  },
): Promise<DeclaredConflictRow[]> {
  const userId = by.userId ?? null;
  const practitionerId = by.practitionerId ?? null;
  const subjectUserId = by.subjectUserId ?? null;
  const subjectLabOrgId = by.subjectLabOrgId ?? null;
  const rows = await sqlOf(tx)<
    { id: string; user_id: string; kind: DeclaredConflictRow['kind']; subject_type: DeclaredConflictRow['subjectType']; subject_id: string; recorded_at: Date }[]
  >`
    select cd.id, cd.user_id, cd.kind, cd.subject_type, cd.subject_id, cd.recorded_at
      from iam.conflict_declarations cd
     where not exists (select 1 from iam.conflict_declarations e where e.ends_declaration_id = cd.id)
       and ((${userId}::uuid is not null and cd.user_id = ${userId}::uuid)
         or (${practitionerId}::uuid is not null and cd.subject_type = 'practitioner' and cd.subject_id = ${practitionerId}::uuid)
         or (${subjectUserId}::uuid is not null and cd.subject_type = 'user' and cd.subject_id = ${subjectUserId}::uuid)
         or (${subjectLabOrgId}::uuid is not null and cd.subject_type = 'lab_org' and cd.subject_id = ${subjectLabOrgId}::uuid))
     order by cd.recorded_at desc, cd.id`;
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
export async function listStaffWithRole(tx: DbTransaction, role: string, fieldId: string | null): Promise<{ userId: string; staffMemberId: string; fieldIds: readonly string[] }[]> {
  const rows = await listEligibleStaff(tx, { role, fieldId });
  return rows.map((r) => ({ userId: r.userId, staffMemberId: r.staffMemberId, fieldIds: r.fieldIds }));
}
