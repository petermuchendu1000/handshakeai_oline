/**
 * SQL behind the system-facing directory queries (10 §5.2): `GetDeliveryAddress`, `GetContactPointConsents`,
 * `GetContactEmailHash`, `FindUserByContactHash`, `ListLabMembers`.
 *
 * Every one of these runs as `app_system` (22, 24 and 12 call them from subscribers and jobs), which reads
 * every `iam` table through `<table>__select__system`. The user → practitioner mapping reads 11's
 * `profile.practitioners` directly, which `app_system` may select: the sanctioned `app` helper
 * `app.practitioner_id_for_user` is granted to `supabase_auth_admin` only (26 owns it, 35 R-086), so an
 * `app_system` grant on it is reported rather than taken here.
 */
import { sqlOf } from '@pantheons/db';
import { timeZoneOrUtc, type DbTransaction } from '@pantheons/kernel';

export type ContactKind = 'email' | 'phone';
export type RecipientKind = 'practitioner' | 'lab_member' | 'staff';

export interface RecipientRow {
  readonly userId: string;
  readonly recipientKind: RecipientKind;
  readonly practitionerId: string | null;
  readonly labOrgId: string | null;
  readonly locale: string;
  readonly timeZone: string;
  readonly userStatus: 'active' | 'limited' | 'deletion_scheduled' | 'deleted';
}

const iso = (d: Date | null): string | null => (d === null ? null : d.toISOString());

/**
 * The person a message is addressed to, resolved from whichever id the caller holds. `preferKind` is the id
 * the caller used, so a staff alert is addressed as staff even when the same person is also a practitioner
 * (one person, several actor kinds — `00` §5.1, D-17).
 */
export async function findRecipient(
  tx: DbTransaction,
  by: { readonly userId?: string | undefined; readonly practitionerId?: string | undefined; readonly staffMemberId?: string | undefined },
): Promise<RecipientRow | null> {
  const sql = sqlOf(tx);
  let userId = by.userId ?? null;
  let preferKind: RecipientKind | null = null;
  if (userId === null && by.practitionerId !== undefined) {
    const rows = await sql<{ user_id: string }[]>`select user_id from app.practitioner_user_facts(${by.practitionerId})`;
    userId = rows[0]?.user_id ?? null;
    preferKind = 'practitioner';
  }
  if (userId === null && by.staffMemberId !== undefined) {
    const rows = await sql<{ user_id: string }[]>`select user_id from iam.staff_members where id = ${by.staffMemberId}`;
    userId = rows[0]?.user_id ?? null;
    preferKind = 'staff';
  }
  if (userId === null) return null;
  if (preferKind === null && by.practitionerId !== undefined) preferKind = 'practitioner';
  if (preferKind === null && by.staffMemberId !== undefined) preferKind = 'staff';

  const rows = await sql<
    { id: string; locale: string; time_zone: string; status: RecipientRow['userStatus']; actor_kinds_held: string[]; practitioner_id: string | null; lab_org_id: string | null }[]
  >`
    select u.id, u.locale, u.time_zone, u.status, u.actor_kinds_held,
           (select p.id from profile.practitioners p where p.user_id = u.id) as practitioner_id,
           (select m.lab_org_id from iam.lab_memberships m
             where m.user_id = u.id and m.status = 'active' order by m.joined_at nulls last, m.id limit 1) as lab_org_id
      from iam.users u
     where u.id = ${userId}`;
  const r = rows[0];
  if (!r) return null;
  const held = r.actor_kinds_held;
  const kind: RecipientKind =
    preferKind !== null && held.includes(preferKind)
      ? preferKind
      : held.includes('practitioner')
        ? 'practitioner'
        : held.includes('lab_member')
          ? 'lab_member'
          : held.includes('staff')
            ? 'staff'
            : (preferKind ?? 'practitioner');
  return {
    userId: r.id,
    recipientKind: kind,
    practitionerId: r.practitioner_id,
    labOrgId: r.lab_org_id,
    locale: r.locale,
    // 22 schedules quiet hours and send windows from this, so an unresolvable zone is worse here than on a
    // page: it would throw inside a job rather than in front of the person it concerns.
    timeZone: timeZoneOrUtc(r.time_zone),
    userStatus: r.status,
  };
}

export interface DeliveryContactRow {
  readonly contactPointId: string;
  readonly address: string | null;
  readonly addressSha256: string;
  readonly changedAt: string | null;
  readonly isBouncing: boolean;
}

/**
 * The verified contact point a message goes to. Email: the primary verified address. Phone: the verified
 * number that consented to security messages (E-09 consent 1 is required for recovery use; `phoneChannel`
 * narrows it to SMS or WhatsApp). A removed, erased or unverified point is never returned.
 */
export async function findDeliveryContact(
  tx: DbTransaction,
  userId: string,
  kind: ContactKind,
): Promise<DeliveryContactRow | null> {
  const rows = await sqlOf(tx)<
    { id: string; value_normalised: string | null; value_sha256: string; verified_at: Date | null; updated_at: Date; is_bouncing: boolean }[]
  >`
    select cp.id, cp.value_normalised, cp.value_sha256, cp.verified_at, cp.updated_at, cp.is_bouncing
      from iam.contact_points cp
     where cp.user_id = ${userId}
       and cp.kind = ${kind}
       and cp.status = 'verified'
       and (${kind}::text = 'email' or cp.consent_security_messages_at is not null)
     order by cp.is_primary desc, cp.verified_at nulls last, cp.id
     limit 1`;
  const r = rows[0];
  if (!r) return null;
  return {
    contactPointId: r.id,
    address: r.value_normalised,
    addressSha256: r.value_sha256,
    changedAt: iso(r.verified_at) ?? r.updated_at.toISOString(),
    isBouncing: r.is_bouncing,
  };
}

/** True while an account closure is past `executing` or the user row is deleted: 22 must not send (C15). */
export async function isAccountClosed(tx: DbTransaction, userId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ closed: boolean }[]>`
    select (u.status = 'deleted'
            or exists (select 1 from iam.account_closures c
                        where c.user_id = u.id and c.status in ('executing','erasing','closed'))) as closed
      from iam.users u where u.id = ${userId}`;
  return rows[0]?.closed ?? true;
}

export interface ConsentRow {
  readonly emailVerified: boolean;
  readonly smsVerified: boolean;
  readonly whatsappVerified: boolean;
  readonly consentSecurityMessagesAt: string | null;
  readonly consentAlertsAt: string | null;
}

/** Channel availability and the two E-09 consents per user (10 §2.2 `contact_points`; 22 `GetContactPointConsents`). */
export async function readContactConsents(tx: DbTransaction, userId: string): Promise<ConsentRow> {
  const rows = await sqlOf(tx)<
    { email_verified: boolean; sms_verified: boolean; whatsapp_verified: boolean; consent_security: Date | null; consent_alerts: Date | null }[]
  >`
    select coalesce(bool_or(cp.kind = 'email'), false) as email_verified,
           coalesce(bool_or(cp.kind = 'phone' and cp.phone_channel = 'sms'), false) as sms_verified,
           coalesce(bool_or(cp.kind = 'phone' and cp.phone_channel = 'whatsapp'), false) as whatsapp_verified,
           max(cp.consent_security_messages_at) as consent_security,
           max(cp.consent_alerts_at) as consent_alerts
      from iam.contact_points cp
     where cp.user_id = ${userId} and cp.status = 'verified'`;
  const r = rows[0];
  return {
    emailVerified: r?.email_verified ?? false,
    smsVerified: r?.sms_verified ?? false,
    whatsappVerified: r?.whatsapp_verified ?? false,
    consentSecurityMessagesAt: iso(r?.consent_security ?? null),
    consentAlertsAt: iso(r?.consent_alerts ?? null),
  };
}

/** The keyed hash of a user's verified primary email (12's intent conversion; never the address itself). */
export async function findPrimaryEmailHash(tx: DbTransaction, userId: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ value_sha256: string }[]>`
    select cp.value_sha256 from iam.contact_points cp
     where cp.user_id = ${userId} and cp.kind = 'email' and cp.status = 'verified'
     order by cp.is_primary desc, cp.verified_at nulls last, cp.id limit 1`;
  return rows[0]?.value_sha256 ?? null;
}

/**
 * The user behind a keyed contact hash, **only** when exactly one verified contact point matches (35 R-070):
 * a shared or re-used address must never resolve to a person, because 24 opens a ticket on the answer.
 */
export async function findUserByContactHash(tx: DbTransaction, kind: ContactKind, addressSha256: string): Promise<RecipientRow | null> {
  const rows = await sqlOf(tx)<{ user_id: string; matches: number }[]>`
    select min(cp.user_id::text)::uuid as user_id, count(distinct cp.user_id)::int as matches
      from iam.contact_points cp
     where cp.kind = ${kind} and cp.value_sha256 = ${addressSha256} and cp.status = 'verified'`;
  const r = rows[0];
  if (!r || r.matches !== 1 || r.user_id === null) return null;
  return findRecipient(tx, { userId: r.user_id });
}

export interface LabMemberRow {
  readonly userId: string;
  readonly membershipId: string;
  readonly roleCode: string;
  readonly roleName: string;
  readonly status: string;
  readonly projectScope: 'all' | 'selected';
  readonly projectIds: readonly string[];
  readonly expiresAt: string | null;
  readonly joinedAt: string | null;
  readonly lastActiveAt: string | null;
  readonly emailMasked: string | null;
  readonly lockVersion: number;
}

/** Members of a tenant, optionally narrowed to role codes (L-21; 22 addresses a tenant's admins). */
export async function listLabMembers(tx: DbTransaction, labOrgId: string, roles: readonly string[] | null): Promise<LabMemberRow[]> {
  const rows = await sqlOf(tx)<
    {
      user_id: string | null; id: string; role_code: string; role_name: string; status: string;
      project_scope: 'all' | 'selected'; project_ids: string[]; expires_at: Date | null; joined_at: Date | null;
      last_active_at: Date | null; lock_version: number; email_normalised: string | null;
    }[]
  >`
    select m.user_id, m.id, r.code as role_code, r.name as role_name, m.status, m.project_scope,
           coalesce((select array_agg(mp.project_id) from iam.lab_membership_projects mp where mp.membership_id = m.id), '{}') as project_ids,
           m.expires_at, m.joined_at, m.lock_version,
           -- "Last active" comes from a definer helper: a lab admin cannot read a colleague's session rows
           -- through RLS, and an empty read there would show as "never signed in", which is a lie (L-21).
           iam.lab_member_last_active(m.lab_org_id, m.user_id) as last_active_at,
           -- The address the person was invited at, so L-21 can tell two holders of one role apart. Null
           -- for a membership that arrived without an invitation; 10 never guesses at an identity.
           (select i.email_normalised from iam.lab_invitations i where i.membership_id = m.id order by i.created_at limit 1)
             as email_normalised
      from iam.lab_memberships m
      join iam.roles r on r.id = m.role_id
     where m.lab_org_id = ${labOrgId}
       and m.status <> 'removed'
       and (${roles === null} or r.code = any (${roles === null ? [] : [...roles]}::text[]))
     order by r.code, m.id`;
  return rows
    .filter((r): r is typeof r & { user_id: string } => r.user_id !== null)
    .map((r) => ({
      userId: r.user_id,
      membershipId: r.id,
      roleCode: r.role_code,
      roleName: r.role_name,
      status: r.status,
      projectScope: r.project_scope,
      projectIds: r.project_ids,
      expiresAt: iso(r.expires_at),
      joinedAt: iso(r.joined_at),
      lastActiveAt: iso(r.last_active_at),
      emailMasked: r.email_normalised === null ? null : maskAddress(r.email_normalised),
      lockVersion: r.lock_version,
    }));
}

export interface LabInvitationRow {
  readonly invitationId: string;
  readonly membershipId: string;
  readonly emailMasked: string;
  readonly roleCode: string;
  readonly kind: 'member' | 'guest';
  readonly status: string;
  readonly expiresAt: string;
  readonly sendCount: number;
}

/** Pending and recent invitations of a tenant, with the address masked (never the full address, `00` §9.1). */
export async function listLabInvitations(tx: DbTransaction, labOrgId: string): Promise<LabInvitationRow[]> {
  const rows = await sqlOf(tx)<
    { id: string; membership_id: string; email_normalised: string | null; role_code: string; kind: 'member' | 'guest'; status: string; expires_at: Date; send_count: number }[]
  >`
    select i.id, i.membership_id, i.email_normalised, r.code as role_code, i.kind, i.status, i.expires_at, i.send_count
      from iam.lab_invitations i
      join iam.lab_memberships m on m.id = i.membership_id
      join iam.roles r on r.id = m.role_id
     where i.lab_org_id = ${labOrgId}
     order by i.created_at desc
     limit 200`;
  return rows.map((r) => ({
    invitationId: r.id,
    membershipId: r.membership_id,
    emailMasked: maskAddress(r.email_normalised),
    roleCode: r.role_code,
    kind: r.kind,
    status: r.status,
    expiresAt: r.expires_at.toISOString(),
    sendCount: r.send_count,
  }));
}

/** `a••••@example.org`: the S-02/S-05 mask, so a list of invitations carries no full address. */
export function maskAddress(value: string | null): string {
  if (value === null) return '••••';
  const at = value.indexOf('@');
  if (at <= 0) return '••••';
  const local = value.slice(0, at);
  return `${local.slice(0, 1)}${'•'.repeat(Math.max(1, Math.min(4, local.length - 1)))}${value.slice(at)}`;
}
