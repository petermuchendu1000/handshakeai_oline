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
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, lab_org_id, auth_method, aal, aal2_reached_at, device_label,
                                      device_sha256, is_new_device, last_seen_at, idle_expires_at, absolute_expires_at, created_by)
    values (${s.sessionId}, ${s.userId}, ${s.actorKind}, ${s.host}, ${s.labOrgId}, ${s.authMethod}, ${s.aal},
            -- A session created already at aal2 (the provider verified a factor before CompleteSignIn ran) has
            -- reached aal2 now. Without this stamp iam.RequireRecentMfa (35 R-081) reads "no step-up ever" and
            -- fails closed, which locks the owner out of E-50 and E-49 on a session they just proved twice.
            case when ${s.aal} = 'aal2' then now() end, ${s.deviceLabel},
            ${s.deviceSha256}, ${s.isNewDevice}, now(), ${s.idleExpiresAt}, ${s.absoluteExpiresAt}, ${s.userId})
    returning id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('session_contexts insert returned no id');
  return id;
}

/**
 * Raises the observed assurance level; never lowers it.
 *
 * An `aal2` assertion always re-stamps `aal2_reached_at` — the moment of the step-up, which
 * `iam.RequireRecentMfa` measures against (`35` R-081) — including on a session that is **already** `aal2`.
 * A caller only passes `aal2` once the provider has verified a factor, so that is a fresh step-up; scoping
 * the write to `aal = 'aal1'` would make the S-04 re-challenge (10 §4.1 replay branch) and `EnrollMfaFactor`
 * silent no-ops, leaving a stale session permanently unable to pass its own step-up check.
 */
export async function raiseSessionAal(writer: DbTransaction, sessionId: string, userId: string, aal: 'aal1' | 'aal2'): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.session_contexts
       set aal = 'aal2',
           aal2_reached_at = now()
     where session_id = ${sessionId} and user_id = ${userId} and revoked_at is null and ${aal} = 'aal2'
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

/** The actor's own session row by **context id** (E-50 lists context ids, not provider session ids). */
export async function findOwnSessionContextById(tx: DbTransaction, id: string, userId: string): Promise<SessionContextRow | null> {
  const rows = await sqlOf(tx)<SessionRaw[]>`
    select id, session_id, user_id, actor_kind, host, lab_org_id, aal, last_seen_at, idle_expires_at, absolute_expires_at, revoked_at
      from iam.session_contexts where id = ${id} and user_id = ${userId}`;
  return rows[0] ? toSession(rows[0]) : null;
}

/**
 * The L-shell tenant switcher (10 §5.1 `SelectLabOrg`). Only a live `lab_member` session moves, and the
 * `ck_session_contexts__lab_org_id` check means a lab session always keeps a tenant, so the new value is never
 * null. Nothing else about the session changes: a switch is not a new sign-in.
 */
export async function switchSessionLabOrg(writer: DbTransaction, sessionId: string, userId: string, labOrgId: string): Promise<string | null> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.session_contexts set lab_org_id = ${labOrgId}
     where session_id = ${sessionId} and user_id = ${userId} and revoked_at is null and actor_kind = 'lab_member'
    returning id`;
  return rows[0]?.id ?? null;
}

/** A live, unexpired, active membership of this user in this tenant — ids only (principle 4). */
export async function activeMembershipId(tx: DbTransaction, userId: string, labOrgId: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select id from iam.lab_memberships
     where user_id = ${userId} and lab_org_id = ${labOrgId} and status = 'active'
       and (expires_at is null or expires_at > now())
     limit 1`;
  return rows[0]?.id ?? null;
}

/**
 * Whether the policy requires two-step sign-in for this person, as booleans only — never the role code, the
 * tenant's settings or anything else the caller did not ask for (principle 4). Feeds `mfaRequirement`.
 */
export async function readMfaPolicyFacts(tx: DbTransaction, userId: string): Promise<{ labRoleRequiresMfa: boolean; labOrgRequiresMfa: boolean }> {
  const rows = await sqlOf(tx)<{ role_requires: boolean; org_requires: boolean }[]>`
    select coalesce(bool_or(r.requires_mfa), false) as role_requires,
           coalesce(bool_or(coalesce(p.mfa_required_all, false)), false) as org_requires
      from iam.lab_memberships m
      join iam.roles r on r.id = m.role_id
      left join iam.lab_access_policies p on p.lab_org_id = m.lab_org_id
     where m.user_id = ${userId} and m.status = 'active' and (m.expires_at is null or m.expires_at > now())`;
  return { labRoleRequiresMfa: rows[0]?.role_requires ?? false, labOrgRequiresMfa: rows[0]?.org_requires ?? false };
}

/**
 * One live recovery code, consumed (10 §4.2 item 2; S-04). `returning` makes the claim and the check one
 * statement, so two requests with the same code cannot both succeed.
 */
export async function consumeRecoveryCode(writer: DbTransaction, userId: string, codeSha256: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.mfa_recovery_codes set used_at = now()
     where user_id = ${userId} and code_sha256 = ${codeSha256} and used_at is null and superseded_at is null
    returning id`;
  return rows.length === 1;
}

/** Live codes left for one user (the read helper is `iam.recovery_codes_remaining()` for the owner's own). */
export async function countLiveRecoveryCodes(tx: DbTransaction, userId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select count(*)::int as n from iam.mfa_recovery_codes
     where user_id = ${userId} and used_at is null and superseded_at is null`;
  return rows[0]?.n ?? 0;
}

/**
 * Back to "no second step": the enrolment stamp is cleared and every live recovery code is superseded, so a
 * code from the old batch cannot be replayed after the factors are deleted. The provider-side
 * `AuthAdminPort.deleteFactor` is the flow's after-commit step (00 §10).
 */
export async function clearMfaEnrolment(writer: DbTransaction, userId: string): Promise<void> {
  const sql = sqlOf(writer);
  await sql`update iam.mfa_recovery_codes set superseded_at = now() where user_id = ${userId} and used_at is null and superseded_at is null`;
  await sql`update iam.users set mfa_enrolled_at = null where id = ${userId}`;
}

/** Lowers the session to `aal1` after the factors are gone, so the next sensitive action asks for a step-up. */
export async function lowerSessionAal(writer: DbTransaction, userId: string): Promise<void> {
  await sqlOf(writer)`
    update iam.session_contexts set aal = 'aal1', aal2_reached_at = null
     where user_id = ${userId} and revoked_at is null and aal = 'aal2'`;
}
