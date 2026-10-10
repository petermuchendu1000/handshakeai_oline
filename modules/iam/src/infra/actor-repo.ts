/**
 * The one query behind GetActorContext (10 §4.3): run with the provisional actor the verified token names, so the
 * database itself decides. `app.actor_kind()` answers `anonymous` for a missing, revoked or expired session, another
 * user's session, another actor kind or a deleted user (35 R-075); the owner policies then hide every row, so a
 * revoked session reads nothing (I-10-06).
 */
import { sqlOf } from '@pantheons/db';
import { instantFromEpochMs, timeZoneOrUtc, type DbTransaction, type Instant } from '@pantheons/kernel';

export interface ResolvedSessionRow {
  readonly actorKind: 'anonymous' | 'practitioner' | 'lab_member' | 'staff';
  readonly practitionerId: string | null;
  readonly staffMemberId: string | null;
  readonly sessionContextId: string;
  readonly labOrgId: string | null;
  readonly aal: 'aal1' | 'aal2';
  readonly lastSeenAt: Instant;
  readonly idleExpiresAt: Instant;
  readonly absoluteExpiresAt: Instant;
  readonly userStatus: 'active' | 'limited' | 'deletion_scheduled' | 'deleted';
  readonly locale: string;
  readonly timeZone: string;
  readonly mfaEnrolled: boolean;
  /**
   * Whether this lab member's role, or their organisation's policy, requires two-step sign-in (10 §4.2 item 3).
   * Read through `iam.lab_member_mfa_required`, a definer: `iam.lab_access_policies` needs `org:configure`,
   * which `app.has_lab_permission` withholds until the session is `aal2` — so the fact that would tell the
   * person to enrol is otherwise unreadable exactly while they have not enrolled. False for other kinds.
   */
  readonly labMfaRequired: boolean;
}

export async function resolveSession(tx: DbTransaction, sessionId: string): Promise<ResolvedSessionRow | null> {
  const rows = await sqlOf(tx)<
    {
      actor_kind: ResolvedSessionRow['actorKind']; practitioner_id: string | null; staff_member_id: string | null; id: string;
      lab_org_id: string | null; aal: 'aal1' | 'aal2'; last_seen_at: Date; idle_expires_at: Date; absolute_expires_at: Date;
      status: ResolvedSessionRow['userStatus']; locale: string; time_zone: string; mfa_enrolled_at: Date | null;
      lab_mfa_required: boolean;
    }[]
  >`
    select app.actor_kind() as actor_kind, app.practitioner_id() as practitioner_id, app.staff_member_id() as staff_member_id,
           sc.id, sc.lab_org_id, sc.aal, sc.last_seen_at, sc.idle_expires_at, sc.absolute_expires_at,
           u.status, u.locale, u.time_zone, u.mfa_enrolled_at,
           coalesce(iam.lab_member_mfa_required(sc.lab_org_id, sc.user_id), false) as lab_mfa_required
      from iam.session_contexts sc
      join iam.users u on u.id = sc.user_id
     where sc.session_id = ${sessionId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    actorKind: r.actor_kind,
    practitionerId: r.practitioner_id,
    staffMemberId: r.staff_member_id,
    sessionContextId: r.id,
    labOrgId: r.lab_org_id,
    aal: r.aal,
    lastSeenAt: instantFromEpochMs(r.last_seen_at.getTime()),
    idleExpiresAt: instantFromEpochMs(r.idle_expires_at.getTime()),
    absoluteExpiresAt: instantFromEpochMs(r.absolute_expires_at.getTime()),
    userStatus: r.status,
    locale: r.locale,
    // The read boundary, and the one that matters for rows already stored. IANA renames and removes zones, so
    // a value that was valid when it was written can stop being valid; `Intl` then throws rather than
    // returning anything, and the throw lands in whichever page next formatted a date. Degrading here means a
    // person whose zone was deprecated sees UTC, not a crashed page — and never a refused session.
    timeZone: timeZoneOrUtc(r.time_zone),
    mfaEnrolled: r.mfa_enrolled_at !== null,
    labMfaRequired: r.lab_mfa_required,
  };
}

/** Role codes of the request's own active grants (RLS `access_grants__select__own`). */
export async function activeStaffRoleCodes(tx: DbTransaction, staffMemberId: string): Promise<string[]> {
  const rows = await sqlOf(tx)<{ code: string }[]>`
    select distinct r.code
      from iam.access_grants g
      join iam.roles r on r.id = g.role_id and r.status = 'active'
     where g.staff_member_id = ${staffMemberId}
       and g.starts_at <= now() and g.expires_at > now()
       and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
       and not exists (select 1 from iam.access_grants g2 where g2.supersedes_grant_id = g.id and g2.starts_at <= now())
     order by r.code`;
  return rows.map((r) => r.code);
}

export interface SessionListRow {
  readonly sessionContextId: string;
  readonly deviceLabel: string | null;
  readonly cityRegion: string | null;
  readonly host: 'app' | 'labs' | 'ops';
  readonly lastSeenAt: Instant;
  readonly createdAt: Instant;
  readonly isCurrent: boolean;
}

/** Live sessions of the request user (owner policy), newest activity first. */
export async function listOwnSessions(tx: DbTransaction, currentSessionId: string): Promise<SessionListRow[]> {
  const rows = await sqlOf(tx)<{ id: string; device_label: string | null; ip_city_region: string | null; host: SessionListRow['host']; last_seen_at: Date; created_at: Date; session_id: string }[]>`
    select id, device_label, ip_city_region, host, last_seen_at, created_at, session_id
      from iam.session_contexts
     where revoked_at is null and absolute_expires_at > now() and idle_expires_at > now()
     order by last_seen_at desc
     limit 50`;
  return rows.map((r) => ({
    sessionContextId: r.id,
    deviceLabel: r.device_label,
    cityRegion: r.ip_city_region,
    host: r.host,
    lastSeenAt: instantFromEpochMs(r.last_seen_at.getTime()),
    createdAt: instantFromEpochMs(r.created_at.getTime()),
    isCurrent: r.session_id === currentSessionId,
  }));
}

export async function recoveryCodesRemaining(tx: DbTransaction): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select iam.recovery_codes_remaining() as n`;
  return rows[0]?.n ?? 0;
}
