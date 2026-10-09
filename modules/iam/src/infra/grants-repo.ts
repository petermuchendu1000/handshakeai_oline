/** SQL for staff grants (10 §2.2 access_grants, access_grant_revocations, staff_members; A-29). */
import { sqlOf } from '@pantheons/db';
import { instantFromEpochMs, type DbTransaction, type Instant } from '@pantheons/kernel';

export interface ExpiredGrant {
  readonly grantId: string;
  readonly staffMemberId: string;
  readonly clientLabOrgIds: readonly string[];
}

/**
 * Grants past `expires_at`, not revoked, with no `iam.staff_access.expired` event yet (the outbox is the
 * idempotency record: aggregate `staff_access` = grant id). Runs as app_system, which reads platform tables.
 */
export async function findNewlyExpiredGrants(tx: DbTransaction, limit: number): Promise<ExpiredGrant[]> {
  const rows = await sqlOf(tx)<{ id: string; staff_member_id: string; client_lab_org_ids: string[] }[]>`
    select g.id, g.staff_member_id, g.client_lab_org_ids
      from iam.access_grants g
     where g.expires_at <= now()
       and not exists (select 1 from iam.access_grant_revocations r where r.access_grant_id = g.id)
       and not exists (select 1 from platform.outbox_events e
                        where e.type = 'iam.staff_access.expired' and e.aggregate_type = 'staff_access' and e.aggregate_id = g.id)
     order by g.expires_at, g.id
     limit ${limit}`;
  return rows.map((r) => ({ grantId: r.id, staffMemberId: r.staff_member_id, clientLabOrgIds: r.client_lab_org_ids }));
}

export interface StaffGrantView {
  readonly grantId: string;
  readonly staffMemberId: string;
  readonly displayName: string | null;
  readonly roleCode: string;
  readonly roleName: string;
  readonly clientScope: 'all' | 'listed';
  readonly clientCount: number;
  readonly fieldScope: 'all' | 'listed';
  readonly startsAt: Instant;
  readonly expiresAt: Instant;
  readonly isBreakGlass: boolean;
  readonly state: 'active' | 'scheduled' | 'expired' | 'revoked';
}

/** Grants the request may see (RLS: own grants, or `staff_access:read`), newest first. */
export async function listVisibleGrants(tx: DbTransaction, limit: number, now: Instant): Promise<StaffGrantView[]> {
  const rows = await sqlOf(tx)<
    {
      id: string; staff_member_id: string; display_name: string | null; role_code: string; role_name: string;
      client_scope: 'all' | 'listed'; client_count: number; field_scope: 'all' | 'listed'; starts_at: Date; expires_at: Date;
      is_break_glass: boolean; revoked: boolean;
    }[]
  >`
    select g.id, g.staff_member_id, sm.display_name, r.code as role_code, r.name as role_name, g.client_scope,
           cardinality(g.client_lab_org_ids) as client_count, g.field_scope, g.starts_at, g.expires_at, g.is_break_glass,
           exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id) as revoked
      from iam.access_grants g
      join iam.roles r on r.id = g.role_id
      left join iam.staff_members sm on sm.id = g.staff_member_id
     order by g.recorded_at desc
     limit ${limit}`;
  const nowMs = Date.parse(now);
  return rows.map((r) => ({
    grantId: r.id,
    staffMemberId: r.staff_member_id,
    displayName: r.display_name,
    roleCode: r.role_code,
    roleName: r.role_name,
    clientScope: r.client_scope,
    clientCount: r.client_count,
    fieldScope: r.field_scope,
    startsAt: instantFromEpochMs(r.starts_at.getTime()),
    expiresAt: instantFromEpochMs(r.expires_at.getTime()),
    isBreakGlass: r.is_break_glass,
    state: r.revoked ? 'revoked' : r.expires_at.getTime() <= nowMs ? 'expired' : r.starts_at.getTime() > nowMs ? 'scheduled' : 'active',
  }));
}

export interface StaffMemberView {
  readonly staffMemberId: string;
  readonly displayName: string;
  readonly team: string;
  readonly isExternal: boolean;
  readonly status: 'active' | 'suspended' | 'offboarded';
}

/** The staff directory (RLS: visible to staff sessions only). */
export async function listStaffMembers(tx: DbTransaction, limit: number): Promise<StaffMemberView[]> {
  const rows = await sqlOf(tx)<{ id: string; display_name: string; team: string; is_external: boolean; status: StaffMemberView['status'] }[]>`
    select id, display_name, team, is_external, status from iam.staff_members order by display_name limit ${limit}`;
  return rows.map((r) => ({ staffMemberId: r.id, displayName: r.display_name, team: r.team, isExternal: r.is_external, status: r.status }));
}
