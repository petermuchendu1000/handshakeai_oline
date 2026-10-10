/**
 * SQL for the sign-in path: auth throttles, sign-in attempts, users, contact points and session contexts
 * (10 §2.2). Every function takes the transaction it must run in; writes are called inside
 * `ctx.asWriter('iam', …)` by the commands, reads through the role the caller is in.
 */
import { sqlOf } from '@pantheons/db';
import { instantFromEpochMs, type DbTransaction, type Instant } from '@pantheons/kernel';
import type { ThrottleState } from '../domain/throttle';

const at = (d: Date | null): Instant | null => (d === null ? null : instantFromEpochMs(d.getTime()));

// ---- auth_throttles ------------------------------------------------------------------------------------------

export async function lockThrottle(writer: DbTransaction, key: string): Promise<ThrottleState | null> {
  const rows = await sqlOf(writer)<{ window_started_at: Date; attempt_count: number; locked_until: Date | null }[]>`
    select window_started_at, attempt_count, locked_until from iam.auth_throttles where throttle_key = ${key} for update`;
  const r = rows[0];
  return r ? { windowStartedAt: at(r.window_started_at) as Instant, attemptCount: r.attempt_count, lockedUntil: at(r.locked_until) } : null;
}

export async function saveThrottle(writer: DbTransaction, key: string, state: ThrottleState): Promise<void> {
  await sqlOf(writer)`
    insert into iam.auth_throttles (throttle_key, window_started_at, attempt_count, locked_until, updated_at)
    values (${key}, ${state.windowStartedAt}, ${state.attemptCount}, ${state.lockedUntil}, now())
    on conflict (throttle_key) do update
      set window_started_at = excluded.window_started_at, attempt_count = excluded.attempt_count,
          locked_until = excluded.locked_until, updated_at = now()`;
}

// ---- sign_in_attempts ----------------------------------------------------------------------------------------

export async function insertSignInAttempt(
  writer: DbTransaction,
  a: { emailSha256: string; emailMasked: string; browserNonceSha256: string; nextPath: string | null; expiresAt: Instant },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.sign_in_attempts (email_sha256, email_masked, browser_nonce_sha256, next_path, status, expires_at)
    values (${a.emailSha256}, ${a.emailMasked}, ${a.browserNonceSha256}, ${a.nextPath}, 'sent', ${a.expiresAt})
    returning id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('sign_in_attempts insert returned no id');
  return id;
}

export async function markAttempt(writer: DbTransaction, attemptId: string, status: 'completed' | 'completed_elsewhere'): Promise<void> {
  await sqlOf(writer)`
    update iam.sign_in_attempts set status = ${status}, completed_at = now()
     where id = ${attemptId} and status in ('sent', 'completed_elsewhere')`;
}

/** Through the read helper `iam.sign_in_attempt_status` (any role; nonce-bound). */
export async function readSignInAttempt(tx: DbTransaction, attemptId: string, browserNonceSha256: string) {
  const rows = await sqlOf(tx)<{ status: 'sent' | 'completed' | 'completed_elsewhere' | 'expired'; email_masked: string; next_path: string | null; expires_at: Date }[]>`
    select status, email_masked, next_path, expires_at from iam.sign_in_attempt_status(${attemptId}, ${browserNonceSha256})`;
  const r = rows[0];
  return r ? { status: r.status, emailMasked: r.email_masked, nextPath: r.next_path, expiresAt: at(r.expires_at) as Instant } : null;
}

// ---- users and contact points --------------------------------------------------------------------------------

export interface UserRow {
  readonly id: string;
  readonly status: 'active' | 'limited' | 'deletion_scheduled' | 'deleted';
  readonly protectiveLockId: string | null;
}

export async function lockUser(writer: DbTransaction, userId: string): Promise<UserRow | null> {
  const rows = await sqlOf(writer)<{ id: string; status: UserRow['status']; protective_lock_id: string | null }[]>`
    select id, status, protective_lock_id from iam.users where id = ${userId} for update`;
  const r = rows[0];
  return r ? { id: r.id, status: r.status, protectiveLockId: r.protective_lock_id } : null;
}

export async function insertUserWithEmail(
  writer: DbTransaction,
  u: { userId: string; signupHost: string; locale: string; timeZone: string; emailNormalised: string; emailSha256: string; verifiedVia: 'magic_link' | 'email_code' },
): Promise<void> {
  const sql = sqlOf(writer);
  await sql`
    insert into iam.users (id, signup_host, locale, time_zone, first_signed_in_at, last_signed_in_at, created_by)
    values (${u.userId}, ${u.signupHost}, ${u.locale}, ${u.timeZone}, now(), now(), ${u.userId})`;
  // C15 (iam.signup_collects_email_only): the verified email is the only contact value collected at sign-up.
  await sql`
    insert into iam.contact_points (user_id, kind, value_normalised, value_sha256, is_primary, status, verified_at, verified_via, created_by)
    values (${u.userId}, 'email', ${u.emailNormalised}, ${u.emailSha256}, true, 'verified', now(), ${u.verifiedVia}, ${u.userId})`;
}

export async function touchUserSignIn(writer: DbTransaction, userId: string): Promise<void> {
  await sqlOf(writer)`update iam.users set last_signed_in_at = now() where id = ${userId}`;
}

export async function addActorKindHeld(writer: DbTransaction, userId: string, kind: 'practitioner' | 'lab_member' | 'staff'): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.users set actor_kinds_held = array_append(actor_kinds_held, ${kind})
     where id = ${userId} and not (${kind} = any (actor_kinds_held))
    returning id`;
  return rows.length > 0;
}

// ---- host rules ----------------------------------------------------------------------------------------------

export async function activeStaffMemberId(tx: DbTransaction, userId: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select id from iam.staff_members where user_id = ${userId} and status = 'active'`;
  return rows[0]?.id ?? null;
}

/** The tenant for a new lab session: the user's earliest active membership (the L-shell switcher changes it). */
export async function defaultLabOrgId(tx: DbTransaction, userId: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ lab_org_id: string }[]>`
    select lab_org_id from iam.lab_memberships
     where user_id = ${userId} and status = 'active' and (expires_at is null or expires_at > now())
     order by created_at limit 1`;
  return rows[0]?.lab_org_id ?? null;
}

export async function labSessionMaxHours(tx: DbTransaction, labOrgId: string): Promise<number | null> {
  const rows = await sqlOf(tx)<{ session_max_hours: number | null }[]>`select session_max_hours from iam.lab_access_policies where lab_org_id = ${labOrgId}`;
  return rows[0]?.session_max_hours ?? null;
}

// ---- session_contexts ----------------------------------------------------------------------------------------

export interface SessionContextRow {
  readonly id: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly actorKind: 'pending' | 'practitioner' | 'lab_member' | 'staff';
  readonly host: 'app' | 'labs' | 'ops';
  readonly labOrgId: string | null;
  readonly aal: 'aal1' | 'aal2';
  readonly lastSeenAt: Instant;
  readonly idleExpiresAt: Instant;
  readonly absoluteExpiresAt: Instant;
  readonly revokedAt: Instant | null;
}

type SessionRaw = {
  id: string; session_id: string; user_id: string; actor_kind: SessionContextRow['actorKind']; host: SessionContextRow['host'];
  lab_org_id: string | null; aal: SessionContextRow['aal']; last_seen_at: Date; idle_expires_at: Date; absolute_expires_at: Date; revoked_at: Date | null;
};

const toSession = (r: SessionRaw): SessionContextRow => ({
  id: r.id, sessionId: r.session_id, userId: r.user_id, actorKind: r.actor_kind, host: r.host, labOrgId: r.lab_org_id, aal: r.aal,
  lastSeenAt: at(r.last_seen_at) as Instant, idleExpiresAt: at(r.idle_expires_at) as Instant,
  absoluteExpiresAt: at(r.absolute_expires_at) as Instant, revokedAt: at(r.revoked_at),
});

export async function findSessionContext(tx: DbTransaction, sessionId: string): Promise<SessionContextRow | null> {
  const rows = await sqlOf(tx)<SessionRaw[]>`
    select id, session_id, user_id, actor_kind, host, lab_org_id, aal, last_seen_at, idle_expires_at, absolute_expires_at, revoked_at
      from iam.session_contexts where session_id = ${sessionId}`;
  return rows[0] ? toSession(rows[0]) : null;
}

export async function deviceSeenBefore(tx: DbTransaction, userId: string, deviceSha256: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ seen: boolean }[]>`
    select exists (select 1 from iam.session_contexts where user_id = ${userId} and device_sha256 = ${deviceSha256}) as seen`;
  return rows[0]?.seen === true;
}

export async function insertSessionContext(
  writer: DbTransaction,
  s: {
    sessionId: string; userId: string; actorKind: 'practitioner' | 'lab_member' | 'staff'; host: string; labOrgId: string | null;
    authMethod: string; aal: string; deviceLabel: string | null; deviceSha256: string | null; isNewDevice: boolean;
    idleExpiresAt: Instant; absoluteExpiresAt: Instant;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, lab_org_id, auth_method, aal, device_label,
                                      device_sha256, is_new_device, last_seen_at, idle_expires_at, absolute_expires_at, created_by)
    values (${s.sessionId}, ${s.userId}, ${s.actorKind}, ${s.host}, ${s.labOrgId}, ${s.authMethod}, ${s.aal}, ${s.deviceLabel},
            ${s.deviceSha256}, ${s.isNewDevice}, now(), ${s.idleExpiresAt}, ${s.absoluteExpiresAt}, ${s.userId})
    returning id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('session_contexts insert returned no id');
  return id;
}

/** Raises the observed assurance level; never lowers it. */
export async function raiseSessionAal(writer: DbTransaction, sessionId: string, userId: string, aal: 'aal1' | 'aal2'): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.session_contexts
       set aal = ${aal},
           -- The moment of the step-up, which iam.RequireRecentMfa measures against (35 R-081).
           aal2_reached_at = case when ${aal} = 'aal2' then now() else aal2_reached_at end
     where session_id = ${sessionId} and user_id = ${userId} and revoked_at is null and (aal = 'aal1' and ${aal} = 'aal2')
    returning id`;
  return rows.length > 0;
}

export async function revokeSessionContext(writer: DbTransaction, id: string, userId: string, reason: 'signed_out' | 'revoked_by_user'): Promise<string | null> {
  const rows = await sqlOf(writer)<{ session_id: string }[]>`
    update iam.session_contexts set revoked_at = now(), revoked_reason = ${reason}
     where id = ${id} and user_id = ${userId} and revoked_at is null
    returning session_id`;
  return rows[0]?.session_id ?? null;
}

export async function revokeOtherSessionContexts(writer: DbTransaction, userId: string, keepSessionId: string): Promise<number> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.session_contexts set revoked_at = now(), revoked_reason = 'revoked_other_sessions'
     where user_id = ${userId} and session_id <> ${keepSessionId} and revoked_at is null
    returning id`;
  return rows.length;
}

export async function touchSessionContext(writer: DbTransaction, sessionId: string, userId: string, idleExpiresAt: Instant): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.session_contexts set last_seen_at = now(), idle_expires_at = ${idleExpiresAt}
     where session_id = ${sessionId} and user_id = ${userId} and revoked_at is null and absolute_expires_at > now()
    returning id`;
  return rows.length > 0;
}

// ---- MFA -----------------------------------------------------------------------------------------------------

export async function replaceRecoveryCodes(writer: DbTransaction, userId: string, codeSha256s: readonly string[]): Promise<void> {
  const sql = sqlOf(writer);
  await sql`update iam.mfa_recovery_codes set superseded_at = now() where user_id = ${userId} and used_at is null and superseded_at is null`;
  await sql`
    insert into iam.mfa_recovery_codes (user_id, batch_id, code_sha256)
    select ${userId}, b.batch_id, c.code from (select app.uuid_v7() as batch_id) b, unnest(${codeSha256s as string[]}::text[]) as c(code)`;
  await sql`update iam.users set mfa_enrolled_at = coalesce(mfa_enrolled_at, now()) where id = ${userId}`;
}
