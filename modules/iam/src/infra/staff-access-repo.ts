/**
 * SQL for staff members, access requests, grants, revocations and quarterly reviews (10 §2.2, §3.7–§3.9; A-29).
 * `access_grants` and `access_grant_revocations` are append-only: a change is always a new row.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface StaffMemberRow {
  readonly staffMemberId: string;
  readonly userId: string;
  readonly displayName: string;
  readonly team: string;
  readonly isExternal: boolean;
  readonly status: 'active' | 'suspended' | 'offboarded';
  readonly managerStaffMemberId: string | null;
  readonly fieldIds: readonly string[];
}

const staffColumns = (r: {
  id: string;
  user_id: string;
  display_name: string;
  team: string;
  is_external: boolean;
  status: StaffMemberRow['status'];
  manager_staff_member_id: string | null;
  field_ids: string[];
}): StaffMemberRow => ({
  staffMemberId: r.id,
  userId: r.user_id,
  displayName: r.display_name,
  team: r.team,
  isExternal: r.is_external,
  status: r.status,
  managerStaffMemberId: r.manager_staff_member_id,
  fieldIds: r.field_ids,
});

export async function findStaffMember(tx: DbTransaction, staffMemberId: string): Promise<StaffMemberRow | null> {
  const rows = await sqlOf(tx)<Parameters<typeof staffColumns>[0][]>`
    select id, user_id, display_name, team, is_external, status, manager_staff_member_id, field_ids
      from iam.staff_members where id = ${staffMemberId}`;
  const r = rows[0];
  return r === undefined ? null : staffColumns(r);
}

export async function findStaffMemberByUser(tx: DbTransaction, userId: string): Promise<StaffMemberRow | null> {
  const rows = await sqlOf(tx)<Parameters<typeof staffColumns>[0][]>`
    select id, user_id, display_name, team, is_external, status, manager_staff_member_id, field_ids
      from iam.staff_members where user_id = ${userId}`;
  const r = rows[0];
  return r === undefined ? null : staffColumns(r);
}

export async function insertStaffMember(
  writer: DbTransaction,
  input: {
    readonly userId: string;
    readonly displayName: string;
    readonly team: string;
    readonly isExternal: boolean;
    readonly fieldIds: readonly string[];
    readonly managerStaffMemberId: string | null;
    readonly githubLogin: string | null;
    readonly externalAffiliation: string | null;
    readonly startedOn: string;
  },
): Promise<string | null> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.staff_members (user_id, display_name, team, is_external, field_ids, manager_staff_member_id,
                                   github_login, external_affiliation, status, started_on)
    values (${input.userId}, ${input.displayName}, ${input.team}, ${input.isExternal}, ${[...input.fieldIds]}::uuid[],
            ${input.managerStaffMemberId}, ${input.githubLogin}, ${input.externalAffiliation}, 'active', ${input.startedOn}::date)
    on conflict (user_id) do nothing
    returning id`;
  return rows[0]?.id ?? null;
}

export async function markStaffOffboarded(writer: DbTransaction, staffMemberId: string, endedOn: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.staff_members set status = 'offboarded', ended_on = ${endedOn}::date
     where id = ${staffMemberId} and status <> 'offboarded'
    returning id`;
  return rows.length === 1;
}

// ---------------------------------------------------------------------------------------------------------
// Roles and their permissions
// ---------------------------------------------------------------------------------------------------------

export interface RoleRow {
  readonly roleId: string;
  readonly code: string;
  readonly name: string;
  readonly requiresMfa: boolean;
  readonly isTwoPersonGrant: boolean;
  readonly permissions: readonly string[];
}

export async function findStaffRole(tx: DbTransaction, roleCode: string): Promise<RoleRow | null> {
  const rows = await sqlOf(tx)<{ id: string; code: string; name: string; requires_mfa: boolean; is_two_person_grant: boolean; permissions: string[] }[]>`
    select r.id, r.code, r.name, r.requires_mfa, r.is_two_person_grant,
           coalesce((select array_agg(p.code order by p.code)
                       from iam.role_permissions rp join iam.permissions p on p.id = rp.permission_id
                      where rp.role_id = r.id), '{}') as permissions
      from iam.roles r
     where r.code = ${roleCode} and r.actor_kind = 'staff' and r.status = 'active'`;
  const r = rows[0];
  if (!r) return null;
  return { roleId: r.id, code: r.code, name: r.name, requiresMfa: r.requires_mfa, isTwoPersonGrant: r.is_two_person_grant, permissions: r.permissions };
}

// ---------------------------------------------------------------------------------------------------------
// Access requests (10 §2.2, §3.7)
// ---------------------------------------------------------------------------------------------------------

export type RequestStatus = 'requested' | 'awaiting_second_approval' | 'approved' | 'denied' | 'withdrawn' | 'expired';

export interface AccessRequestRow {
  readonly requestId: string;
  readonly requesterStaffMemberId: string;
  readonly roleId: string;
  readonly roleCode: string;
  readonly clientScope: 'all' | 'listed';
  readonly clientLabOrgIds: readonly string[];
  readonly fieldScope: 'all' | 'listed';
  readonly fieldIds: readonly string[];
  readonly requestedDays: number;
  readonly justification: string;
  readonly justificationRef: string | null;
  readonly status: RequestStatus;
  readonly firstApproverStaffMemberId: string | null;
  readonly secondApproverStaffMemberId: string | null;
  readonly expiresAt: string;
}

interface AccessRequestDbRow {
  id: string;
  requester_staff_member_id: string;
  role_id: string;
  role_code: string;
  client_scope: 'all' | 'listed';
  client_lab_org_ids: string[];
  field_scope: 'all' | 'listed';
  field_ids: string[];
  requested_days: number;
  justification: string;
  justification_ref: string | null;
  status: RequestStatus;
  first_approver_staff_member_id: string | null;
  second_approver_staff_member_id: string | null;
  expires_at: Date;
}

const toRequest = (r: AccessRequestDbRow): AccessRequestRow => ({
  requestId: r.id,
  requesterStaffMemberId: r.requester_staff_member_id,
  roleId: r.role_id,
  roleCode: r.role_code,
  clientScope: r.client_scope,
  clientLabOrgIds: r.client_lab_org_ids,
  fieldScope: r.field_scope,
  fieldIds: r.field_ids,
  requestedDays: r.requested_days,
  justification: r.justification,
  justificationRef: r.justification_ref,
  status: r.status,
  firstApproverStaffMemberId: r.first_approver_staff_member_id,
  secondApproverStaffMemberId: r.second_approver_staff_member_id,
  expiresAt: r.expires_at.toISOString(),
});

export async function insertAccessRequest(
  writer: DbTransaction,
  input: {
    readonly requesterStaffMemberId: string;
    readonly roleId: string;
    readonly clientScope: 'all' | 'listed';
    readonly clientLabOrgIds: readonly string[];
    readonly fieldScope: 'all' | 'listed';
    readonly fieldIds: readonly string[];
    readonly requestedDays: number;
    readonly justification: string;
    readonly justificationRef: string | null;
    readonly ttlDays: number;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.access_requests (requester_staff_member_id, role_id, client_scope, client_lab_org_ids,
                                     field_scope, field_ids, requested_days, justification, justification_ref,
                                     status, expires_at)
    values (${input.requesterStaffMemberId}, ${input.roleId}, ${input.clientScope}, ${[...input.clientLabOrgIds]}::uuid[],
            ${input.fieldScope}, ${[...input.fieldIds]}::uuid[], ${input.requestedDays}, ${input.justification},
            ${input.justificationRef}, 'requested', now() + make_interval(days => ${input.ttlDays}))
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.RequestStaffAccess: request row not inserted');
  return id;
}

export async function findAccessRequest(tx: DbTransaction, requestId: string): Promise<AccessRequestRow | null> {
  const rows = await sqlOf(tx)<AccessRequestDbRow[]>`
    select a.*, r.code as role_code from iam.access_requests a join iam.roles r on r.id = a.role_id
     where a.id = ${requestId}`;
  const r = rows[0];
  return r === undefined ? null : toRequest(r);
}

export async function listOpenAccessRequests(tx: DbTransaction, limit: number): Promise<AccessRequestRow[]> {
  const rows = await sqlOf(tx)<AccessRequestDbRow[]>`
    select a.*, r.code as role_code from iam.access_requests a join iam.roles r on r.id = a.role_id
     where a.status in ('requested','awaiting_second_approval')
     order by a.created_at limit ${limit}`;
  return rows.map(toRequest);
}

export async function setRequestFirstApprover(writer: DbTransaction, requestId: string, staffMemberId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.access_requests
       set status = 'awaiting_second_approval', first_approver_staff_member_id = ${staffMemberId}
     where id = ${requestId} and status = 'requested'
    returning id`;
  return rows.length === 1;
}

export async function markRequestApproved(
  writer: DbTransaction,
  requestId: string,
  grantId: string,
  firstApprover: string,
  secondApprover: string | null,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.access_requests
       set status = 'approved', access_grant_id = ${grantId}, decided_at = now(),
           first_approver_staff_member_id = ${firstApprover},
           second_approver_staff_member_id = ${secondApprover}
     where id = ${requestId} and status in ('requested','awaiting_second_approval')
    returning id`;
  return rows.length === 1;
}

export async function markRequestClosed(
  writer: DbTransaction,
  requestId: string,
  status: 'denied' | 'withdrawn' | 'expired',
  note: string | null,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.access_requests set status = ${status}, decided_at = now(), decision_note = ${note}
     where id = ${requestId} and status in ('requested','awaiting_second_approval')
    returning id`;
  return rows.length === 1;
}

export async function findLapsedAccessRequests(tx: DbTransaction, limit: number): Promise<string[]> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select id from iam.access_requests
     where status in ('requested','awaiting_second_approval') and expires_at <= now()
     order by expires_at limit ${limit}`;
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------------------------------------------------
// Access grants (append-only) and revocations
// ---------------------------------------------------------------------------------------------------------

export interface GrantRow {
  readonly grantId: string;
  readonly staffMemberId: string;
  readonly roleId: string;
  readonly roleCode: string;
  readonly clientScope: 'all' | 'listed';
  readonly clientLabOrgIds: readonly string[];
  readonly fieldScope: 'all' | 'listed';
  readonly fieldIds: readonly string[];
  readonly startsAt: string;
  readonly expiresAt: string;
  readonly isBreakGlass: boolean;
  readonly revoked: boolean;
  readonly superseded: boolean;
}

export async function insertAccessGrant(
  writer: DbTransaction,
  input: {
    readonly staffMemberId: string;
    readonly roleId: string;
    readonly clientScope: 'all' | 'listed';
    readonly clientLabOrgIds: readonly string[];
    readonly fieldScope: 'all' | 'listed';
    readonly fieldIds: readonly string[];
    readonly days?: number;
    readonly hours?: number;
    readonly isBreakGlass: boolean;
    readonly breakGlassReasonCode: string | null;
    readonly incidentRef: string | null;
    readonly accessRequestId: string | null;
    readonly accessReviewItemId: string | null;
    readonly supersedesGrantId: string | null;
    readonly grantedByStaffMemberId: string | null;
    readonly secondApproverStaffMemberId: string | null;
    readonly decisionRecordId: string;
    readonly recordedBy: string;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope,
                                   field_ids, starts_at, expires_at, is_break_glass, break_glass_reason_code,
                                   incident_ref, access_request_id, access_review_item_id, supersedes_grant_id,
                                   granted_by_staff_member_id, second_approver_staff_member_id,
                                   decision_record_id, recorded_by)
    values (${input.staffMemberId}, ${input.roleId}, ${input.clientScope}, ${[...input.clientLabOrgIds]}::uuid[],
            ${input.fieldScope}, ${[...input.fieldIds]}::uuid[], now(),
            now() + case when ${input.hours ?? null}::int is not null
                         then make_interval(hours => ${input.hours ?? 0})
                         else make_interval(days => ${input.days ?? 0}) end,
            ${input.isBreakGlass}, ${input.breakGlassReasonCode}, ${input.incidentRef}, ${input.accessRequestId},
            ${input.accessReviewItemId}, ${input.supersedesGrantId}, ${input.grantedByStaffMemberId},
            ${input.secondApproverStaffMemberId}, ${input.decisionRecordId}, ${input.recordedBy})
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.GrantStaffAccess: grant row not inserted');
  return id;
}

export async function findGrant(tx: DbTransaction, grantId: string): Promise<GrantRow | null> {
  const rows = await sqlOf(tx)<
    {
      id: string; staff_member_id: string; role_id: string; role_code: string; client_scope: 'all' | 'listed';
      client_lab_org_ids: string[]; field_scope: 'all' | 'listed'; field_ids: string[]; starts_at: Date; expires_at: Date;
      is_break_glass: boolean; revoked: boolean; superseded: boolean;
    }[]
  >`
    select g.id, g.staff_member_id, g.role_id, r.code as role_code, g.client_scope, g.client_lab_org_ids,
           g.field_scope, g.field_ids, g.starts_at, g.expires_at, g.is_break_glass,
           exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id) as revoked,
           exists (select 1 from iam.access_grants g2 where g2.supersedes_grant_id = g.id) as superseded
      from iam.access_grants g join iam.roles r on r.id = g.role_id
     where g.id = ${grantId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    grantId: r.id,
    staffMemberId: r.staff_member_id,
    roleId: r.role_id,
    roleCode: r.role_code,
    clientScope: r.client_scope,
    clientLabOrgIds: r.client_lab_org_ids,
    fieldScope: r.field_scope,
    fieldIds: r.field_ids,
    startsAt: r.starts_at.toISOString(),
    expiresAt: r.expires_at.toISOString(),
    isBreakGlass: r.is_break_glass,
    revoked: r.revoked,
    superseded: r.superseded,
  };
}

/** Grants that are live right now for one staff member (offboarding and "no grant remains" checks). */
export async function listActiveGrantIds(tx: DbTransaction, staffMemberId: string): Promise<string[]> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select g.id from iam.access_grants g
     where g.staff_member_id = ${staffMemberId}
       and g.starts_at <= now() and g.expires_at > now()
       and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
       and not exists (select 1 from iam.access_grants g2 where g2.supersedes_grant_id = g.id and g2.starts_at <= now())
     order by g.expires_at`;
  return rows.map((r) => r.id);
}

export async function insertGrantRevocation(
  writer: DbTransaction,
  input: {
    readonly accessGrantId: string;
    readonly kind: 'manual' | 'review_not_confirmed' | 'offboarding' | 'security_incident';
    readonly reasonCode: string;
    readonly revokedByStaffMemberId: string | null;
    readonly decisionRecordId: string;
    readonly recordedBy: string | null;
  },
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.access_grant_revocations (access_grant_id, kind, reason_code, revoked_by_staff_member_id,
                                              decision_record_id, recorded_by)
    values (${input.accessGrantId}, ${input.kind}, ${input.reasonCode}, ${input.revokedByStaffMemberId},
            ${input.decisionRecordId}, ${input.recordedBy})
    on conflict (access_grant_id) do nothing
    returning id`;
  return rows.length === 1;
}

// ---------------------------------------------------------------------------------------------------------
// Quarterly access review (10 §2.2, §3.9)
// ---------------------------------------------------------------------------------------------------------

export async function insertAccessReview(writer: DbTransaction, periodLabel: string, windowDays: number): Promise<string | null> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.access_reviews (period_label, opened_at, due_at, status)
    values (${periodLabel}, now(), now() + make_interval(days => ${windowDays}), 'open')
    on conflict (period_label) do nothing
    returning id`;
  return rows[0]?.id ?? null;
}

/**
 * One review item per active grant, assigned to the grantee's manager, else to a `security_admin` who is not
 * the grantee (the reviewer is never the grantee, 10 §2.2).
 */
export async function insertAccessReviewItems(writer: DbTransaction, accessReviewId: string): Promise<number> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.access_review_items (access_review_id, access_grant_id, reviewer_staff_member_id, outcome)
    select ${accessReviewId}, g.id,
           coalesce(sm.manager_staff_member_id,
                    (select a.staff_member_id from iam.access_grants a
                       join iam.roles ar on ar.id = a.role_id and ar.code = 'security_admin'
                       join iam.staff_members asm on asm.id = a.staff_member_id and asm.status = 'active'
                      where a.staff_member_id <> g.staff_member_id
                        and a.starts_at <= now() and a.expires_at > now()
                        and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = a.id)
                      order by a.recorded_at limit 1)),
           'pending'
      from iam.access_grants g
      join iam.staff_members sm on sm.id = g.staff_member_id and sm.status = 'active'
     where g.starts_at <= now() and g.expires_at > now()
       and not g.is_break_glass
       and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
       and not exists (select 1 from iam.access_grants g2 where g2.supersedes_grant_id = g.id and g2.starts_at <= now())
       and coalesce(sm.manager_staff_member_id,
                    (select a.staff_member_id from iam.access_grants a
                       join iam.roles ar on ar.id = a.role_id and ar.code = 'security_admin'
                       join iam.staff_members asm on asm.id = a.staff_member_id and asm.status = 'active'
                      where a.staff_member_id <> g.staff_member_id
                        and a.starts_at <= now() and a.expires_at > now()
                      order by a.recorded_at limit 1)) is not null
    on conflict (access_review_id, access_grant_id) do nothing
    returning id`;
  return rows.length;
}

export interface ReviewItemRow {
  readonly itemId: string;
  readonly accessReviewId: string;
  readonly accessGrantId: string;
  readonly reviewerStaffMemberId: string;
  readonly outcome: 'pending' | 'confirmed' | 'revoked' | 'lapsed';
  readonly periodLabel: string;
  readonly dueAt: string;
  readonly reviewStatus: 'open' | 'closed';
}

export async function findReviewItem(tx: DbTransaction, itemId: string): Promise<ReviewItemRow | null> {
  const rows = await sqlOf(tx)<
    { id: string; access_review_id: string; access_grant_id: string; reviewer_staff_member_id: string; outcome: ReviewItemRow['outcome']; period_label: string; due_at: Date; status: 'open' | 'closed' }[]
  >`
    select i.id, i.access_review_id, i.access_grant_id, i.reviewer_staff_member_id, i.outcome,
           r.period_label, r.due_at, r.status
      from iam.access_review_items i join iam.access_reviews r on r.id = i.access_review_id
     where i.id = ${itemId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    itemId: r.id,
    accessReviewId: r.access_review_id,
    accessGrantId: r.access_grant_id,
    reviewerStaffMemberId: r.reviewer_staff_member_id,
    outcome: r.outcome,
    periodLabel: r.period_label,
    dueAt: r.due_at.toISOString(),
    reviewStatus: r.status,
  };
}

export async function decideReviewItem(
  writer: DbTransaction,
  itemId: string,
  outcome: 'confirmed' | 'revoked' | 'lapsed',
  replacementGrantId: string | null,
  note: string | null,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.access_review_items
       set outcome = ${outcome}, decided_at = now(), replacement_grant_id = ${replacementGrantId}, note = ${note}
     where id = ${itemId} and outcome = 'pending'
    returning id`;
  return rows.length === 1;
}

/** Items still pending past their review's `due_at` (job `iam.lapse_unconfirmed_review_items`). */
export async function findLapsedReviewItems(tx: DbTransaction, limit: number): Promise<{ itemId: string; accessGrantId: string }[]> {
  const rows = await sqlOf(tx)<{ id: string; access_grant_id: string }[]>`
    select i.id, i.access_grant_id from iam.access_review_items i
      join iam.access_reviews r on r.id = i.access_review_id
     where i.outcome = 'pending' and r.due_at <= now() and r.status = 'open'
     order by r.due_at limit ${limit}`;
  return rows.map((r) => ({ itemId: r.id, accessGrantId: r.access_grant_id }));
}

export async function closeCompletedReviews(writer: DbTransaction): Promise<string[]> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.access_reviews set status = 'closed', closed_at = now()
     where status = 'open'
       and not exists (select 1 from iam.access_review_items i
                        where i.access_review_id = access_reviews.id and i.outcome = 'pending')
    returning id`;
  return rows.map((r) => r.id);
}

export interface AccessReviewView {
  readonly accessReviewId: string;
  readonly periodLabel: string;
  readonly openedAt: string;
  readonly dueAt: string;
  readonly status: 'open' | 'closed';
  readonly total: number;
  readonly pending: number;
  readonly confirmed: number;
  readonly revoked: number;
  readonly lapsed: number;
}

export async function listAccessReviews(tx: DbTransaction, limit: number): Promise<AccessReviewView[]> {
  const rows = await sqlOf(tx)<
    { id: string; period_label: string; opened_at: Date; due_at: Date; status: 'open' | 'closed'; total: number; pending: number; confirmed: number; revoked: number; lapsed: number }[]
  >`
    select r.id, r.period_label, r.opened_at, r.due_at, r.status,
           count(i.id)::int as total,
           count(i.id) filter (where i.outcome = 'pending')::int as pending,
           count(i.id) filter (where i.outcome = 'confirmed')::int as confirmed,
           count(i.id) filter (where i.outcome = 'revoked')::int as revoked,
           count(i.id) filter (where i.outcome = 'lapsed')::int as lapsed
      from iam.access_reviews r
      left join iam.access_review_items i on i.access_review_id = r.id
     group by r.id, r.period_label, r.opened_at, r.due_at, r.status
     order by r.period_label desc
     limit ${limit}`;
  return rows.map((r) => ({
    accessReviewId: r.id,
    periodLabel: r.period_label,
    openedAt: r.opened_at.toISOString(),
    dueAt: r.due_at.toISOString(),
    status: r.status,
    total: r.total,
    pending: r.pending,
    confirmed: r.confirmed,
    revoked: r.revoked,
    lapsed: r.lapsed,
  }));
}
