/** SQL for lab memberships and invitations (10 §2.2, §3.4, §3.5; L-21, L-03, S-05). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface MembershipRow {
  readonly membershipId: string;
  readonly labOrgId: string;
  readonly userId: string | null;
  readonly roleId: string;
  readonly roleCode: string;
  readonly roleName: string;
  readonly roleRequiresMfa: boolean;
  readonly projectScope: 'all' | 'selected';
  readonly status: 'invited' | 'active' | 'suspended' | 'removed';
  readonly expiresAt: string | null;
  readonly lockVersion: number;
}

interface MembershipDbRow {
  id: string;
  lab_org_id: string;
  user_id: string | null;
  role_id: string;
  role_code: string;
  role_name: string;
  requires_mfa: boolean;
  project_scope: 'all' | 'selected';
  status: MembershipRow['status'];
  expires_at: Date | null;
  lock_version: number;
}

const toMembership = (r: MembershipDbRow): MembershipRow => ({
  membershipId: r.id,
  labOrgId: r.lab_org_id,
  roleName: r.role_name,
  userId: r.user_id,
  roleId: r.role_id,
  roleCode: r.role_code,
  roleRequiresMfa: r.requires_mfa,
  projectScope: r.project_scope,
  status: r.status,
  expiresAt: r.expires_at === null ? null : r.expires_at.toISOString(),
  lockVersion: r.lock_version,
});

export async function findLabRole(tx: DbTransaction, roleCode: string): Promise<{ roleId: string; requiresMfa: boolean; name: string } | null> {
  const rows = await sqlOf(tx)<{ id: string; requires_mfa: boolean; name: string }[]>`
    select id, requires_mfa, name from iam.roles
     where code = ${roleCode} and actor_kind = 'lab_member' and status = 'active'`;
  const r = rows[0];
  return r === undefined ? null : { roleId: r.id, requiresMfa: r.requires_mfa, name: r.name };
}

export async function findMembership(tx: DbTransaction, membershipId: string): Promise<MembershipRow | null> {
  const rows = await sqlOf(tx)<MembershipDbRow[]>`
    select m.id, m.lab_org_id, m.user_id, m.role_id, r.code as role_code, r.name as role_name, r.requires_mfa, m.project_scope,
           m.status, m.expires_at, m.lock_version
      from iam.lab_memberships m join iam.roles r on r.id = m.role_id
     where m.id = ${membershipId}`;
  const r = rows[0];
  return r === undefined ? null : toMembership(r);
}

/** A live (not removed) membership of this person in this tenant, if any — the `ALREADY_MEMBER` check. */
export async function findLiveMembershipByEmailHash(tx: DbTransaction, labOrgId: string, emailSha256: string): Promise<MembershipRow | null> {
  const rows = await sqlOf(tx)<MembershipDbRow[]>`
    select m.id, m.lab_org_id, m.user_id, m.role_id, r.code as role_code, r.name as role_name, r.requires_mfa, m.project_scope,
           m.status, m.expires_at, m.lock_version
      from iam.lab_memberships m
      join iam.roles r on r.id = m.role_id
     where m.lab_org_id = ${labOrgId}
       and m.status <> 'removed'
       and (exists (select 1 from iam.lab_invitations i
                     where i.membership_id = m.id and i.email_sha256 = ${emailSha256} and i.status = 'pending')
            or exists (select 1 from iam.contact_points cp
                        where cp.user_id = m.user_id and cp.kind = 'email' and cp.status = 'verified'
                          and cp.value_sha256 = ${emailSha256}))
     limit 1`;
  const r = rows[0];
  return r === undefined ? null : toMembership(r);
}

export async function insertMembership(
  writer: DbTransaction,
  input: {
    readonly labOrgId: string;
    readonly userId: string | null;
    readonly roleId: string;
    readonly projectScope: 'all' | 'selected';
    readonly status: 'invited' | 'active';
    readonly expiresAt: string | null;
    readonly isSsoManaged: boolean;
    readonly createdBy: string | null;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, expires_at,
                                     is_sso_managed, joined_at, created_by)
    values (${input.labOrgId}, ${input.userId}, ${input.roleId}, ${input.projectScope}, ${input.status},
            ${input.expiresAt}::timestamptz, ${input.isSsoManaged},
            case when ${input.status} = 'active' then now() else null end, ${input.createdBy})
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.InviteLabMember: membership row not inserted');
  return id;
}

/** Replaces the project restriction of a membership (deletes are fine: the history is in the audit log). */
export async function setMembershipProjects(writer: DbTransaction, labOrgId: string, membershipId: string, projectIds: readonly string[]): Promise<void> {
  const sql = sqlOf(writer);
  await sql`delete from iam.lab_membership_projects where membership_id = ${membershipId}`;
  if (projectIds.length === 0) return;
  await sql`
    insert into iam.lab_membership_projects (lab_org_id, membership_id, project_id)
    select ${labOrgId}, ${membershipId}, unnest(${[...projectIds]}::uuid[])
    on conflict (membership_id, project_id) do nothing`;
}

export async function updateMembershipRole(
  writer: DbTransaction,
  membershipId: string,
  roleId: string,
  projectScope: 'all' | 'selected',
  lockVersion: number,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.lab_memberships set role_id = ${roleId}, project_scope = ${projectScope}
     where id = ${membershipId} and status in ('active','suspended') and lock_version = ${lockVersion}
    returning id`;
  return rows.length === 1;
}

export async function setMembershipStatus(
  writer: DbTransaction,
  membershipId: string,
  status: 'active' | 'suspended' | 'removed',
  lockVersion: number | null,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.lab_memberships
       set status = ${status},
           suspended_at = case when ${status} = 'suspended' then now() else null end,
           removed_at = case when ${status} = 'removed' then now() else removed_at end,
           joined_at = case when ${status} = 'active' then coalesce(joined_at, now()) else joined_at end
     where id = ${membershipId}
       and status <> 'removed'
       and (${lockVersion}::int is null or lock_version = ${lockVersion}::int)
    returning id`;
  return rows.length === 1;
}

/** Guest memberships past their own expiry (job `iam.expire_guest_memberships`, 10 §7). */
export async function findExpiredGuestMemberships(tx: DbTransaction, limit: number): Promise<{ membershipId: string; labOrgId: string; userId: string | null }[]> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; user_id: string | null }[]>`
    select id, lab_org_id, user_id from iam.lab_memberships
     where status = 'active' and expires_at is not null and expires_at <= now()
     order by expires_at limit ${limit}`;
  return rows.map((r) => ({ membershipId: r.id, labOrgId: r.lab_org_id, userId: r.user_id }));
}

// ---------------------------------------------------------------------------------------------------------
// Invitations (10 §2.2, §3.5)
// ---------------------------------------------------------------------------------------------------------

export interface InvitationRow {
  readonly invitationId: string;
  readonly labOrgId: string;
  readonly membershipId: string;
  /** The address the invitation was sent to, so a resend can reach it (`pii:direct`, tenant-scoped). */
  readonly emailNormalised: string;
  readonly emailSha256: string;
  readonly kind: 'member' | 'guest';
  readonly status: 'pending' | 'accepted' | 'revoked' | 'expired';
  readonly expiresAt: string;
  readonly sendCount: number;
}

interface InvitationDbRow {
  id: string;
  lab_org_id: string;
  membership_id: string;
  email_normalised: string;
  email_sha256: string;
  kind: 'member' | 'guest';
  status: InvitationRow['status'];
  expires_at: Date;
  send_count: number;
}

const toInvitation = (r: InvitationDbRow): InvitationRow => ({
  invitationId: r.id,
  labOrgId: r.lab_org_id,
  membershipId: r.membership_id,
  emailNormalised: r.email_normalised,
  emailSha256: r.email_sha256,
  kind: r.kind,
  status: r.status,
  expiresAt: r.expires_at.toISOString(),
  sendCount: r.send_count,
});

export async function insertInvitation(
  writer: DbTransaction,
  input: {
    readonly labOrgId: string;
    readonly membershipId: string;
    readonly emailNormalised: string;
    readonly emailSha256: string;
    readonly tokenSha256: string;
    readonly kind: 'member' | 'guest';
    readonly ttlDays: number;
    readonly invitedByUserId: string | null;
  },
): Promise<string> {
  const sql = sqlOf(writer);
  const rows = await sql<{ id: string }[]>`
    insert into iam.lab_invitations (lab_org_id, membership_id, email_normalised, email_sha256, kind,
                                     token_sha256, status, expires_at, last_sent_at, invited_by_user_id, created_by)
    values (${input.labOrgId}, ${input.membershipId}, ${input.emailNormalised}, ${input.emailSha256}, ${input.kind},
            ${input.tokenSha256}, 'pending', now() + make_interval(days => ${input.ttlDays}), now(),
            ${input.invitedByUserId}, ${input.invitedByUserId})
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.InviteLabMember: invitation row not inserted');
  await sql`update iam.lab_memberships set invitation_id = ${id} where id = ${input.membershipId}`;
  return id;
}

export async function findInvitation(tx: DbTransaction, invitationId: string): Promise<InvitationRow | null> {
  const rows = await sqlOf(tx)<InvitationDbRow[]>`
    select id, lab_org_id, membership_id, email_normalised, email_sha256, kind, status, expires_at, send_count
      from iam.lab_invitations where id = ${invitationId}`;
  const r = rows[0];
  return r === undefined ? null : toInvitation(r);
}

/**
 * The invitation a token names. Read as the writer: `token_sha256` has no column grant to request roles
 * (30 §4.4 item 4), and acceptance happens before the person is a member of anything.
 */
export async function findInvitationByToken(tx: DbTransaction, tokenSha256: string): Promise<InvitationRow | null> {
  const rows = await sqlOf(tx)<InvitationDbRow[]>`
    select id, lab_org_id, membership_id, email_normalised, email_sha256, kind, status, expires_at, send_count
      from iam.lab_invitations where token_sha256 = ${tokenSha256}`;
  const r = rows[0];
  return r === undefined ? null : toInvitation(r);
}

/** Resend: a new token, so the old link stops working, with a fresh expiry and the send counted. */
export async function rotateInvitationToken(writer: DbTransaction, invitationId: string, tokenSha256: string, ttlDays: number, maxSends: number): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.lab_invitations
       set token_sha256 = ${tokenSha256}, expires_at = now() + make_interval(days => ${ttlDays}),
           send_count = send_count + 1, last_sent_at = now()
     where id = ${invitationId} and status = 'pending' and send_count < ${maxSends}
    returning id`;
  return rows.length === 1;
}

export async function setInvitationStatus(
  writer: DbTransaction,
  invitationId: string,
  status: 'accepted' | 'revoked' | 'expired',
  acceptedByUserId: string | null,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.lab_invitations
       set status = ${status},
           accepted_by_user_id = ${acceptedByUserId},
           accepted_at = case when ${status} = 'accepted' then now() else accepted_at end
     where id = ${invitationId} and status = 'pending'
    returning id`;
  return rows.length === 1;
}

/** Pending invitations past `expires_at` (job `iam.expire_invitations`, 10 §7). */
export async function findExpiredInvitations(tx: DbTransaction, limit: number): Promise<{ invitationId: string; membershipId: string; labOrgId: string }[]> {
  const rows = await sqlOf(tx)<{ id: string; membership_id: string; lab_org_id: string }[]>`
    select id, membership_id, lab_org_id from iam.lab_invitations
     where status = 'pending' and expires_at <= now()
     order by expires_at limit ${limit}`;
  return rows.map((r) => ({ invitationId: r.id, membershipId: r.membership_id, labOrgId: r.lab_org_id }));
}

/** True when the user's verified email hashes match the invitation's (`IAM.INVITE_EMAIL_MISMATCH`, L-03). */
export async function userHasVerifiedEmailHash(tx: DbTransaction, userId: string, emailSha256: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ matches: boolean }[]>`
    select exists (select 1 from iam.contact_points cp
                    where cp.user_id = ${userId} and cp.kind = 'email'
                      and cp.status = 'verified' and cp.value_sha256 = ${emailSha256}) as matches`;
  return rows[0]?.matches ?? false;
}

export async function updateLabAccessPolicy(
  writer: DbTransaction,
  labOrgId: string,
  input: { readonly allowGoogle: boolean; readonly mfaRequiredAll: boolean; readonly sessionMaxHours: number | null; readonly guestMaxDays: number | null },
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.lab_access_policies
       set allow_google = ${input.allowGoogle}, mfa_required_all = ${input.mfaRequiredAll},
           session_max_hours = ${input.sessionMaxHours}::int, guest_max_days = ${input.guestMaxDays}::int
     where lab_org_id = ${labOrgId}
    returning id`;
  return rows.length === 1;
}
