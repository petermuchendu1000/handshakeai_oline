/** SQL for contact points and their one-time codes (10 §2.2, §3.2; E-09, E-50). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { ChallengeState } from '../domain/phone';
import type { ContactKind } from './directory-repo';

/** True when the value is already verified on **any** account (`IAM.CONTACT_POINT_IN_USE`, E-09 → E-53). */
export async function isValueVerifiedAnywhere(tx: DbTransaction, kind: ContactKind, valueSha256: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ taken: boolean }[]>`
    select exists (select 1 from iam.contact_points cp
                    where cp.kind = ${kind} and cp.value_sha256 = ${valueSha256} and cp.status = 'verified') as taken`;
  return rows[0]?.taken ?? true;
}

export interface AddedContactPoint {
  readonly contactPointId: string;
  readonly challengeId: string;
}

/**
 * Inserts (or re-uses) an unverified contact point for the owner and a fresh challenge. Re-using the row for
 * the same value keeps one row per number per person, so "Send code again" does not pile up rows.
 */
export async function insertContactPointWithChallenge(
  tx: DbTransaction,
  input: {
    readonly userId: string;
    readonly kind: ContactKind;
    readonly valueNormalised: string;
    readonly valueSha256: string;
    readonly phoneChannel: 'sms' | 'whatsapp' | null;
    readonly codeSha256: string;
    readonly ttlSeconds: number;
    readonly consentSecurityMessages: boolean;
    readonly consentAlerts: boolean;
  },
): Promise<AddedContactPoint> {
  const sql = sqlOf(tx);
  const cp = await sql<{ id: string }[]>`
    insert into iam.contact_points (user_id, kind, value_normalised, value_sha256, phone_channel, status,
                                    consent_security_messages_at, consent_alerts_at, created_by)
    select ${input.userId}, ${input.kind}, ${input.valueNormalised}, ${input.valueSha256}, ${input.phoneChannel}, 'unverified',
           case when ${input.consentSecurityMessages} then now() else null end,
           case when ${input.consentAlerts} then now() else null end,
           ${input.userId}
     where not exists (select 1 from iam.contact_points c
                        where c.user_id = ${input.userId} and c.kind = ${input.kind}
                          and c.value_sha256 = ${input.valueSha256} and c.status = 'unverified')
    returning id`;
  const contactPointId =
    cp[0]?.id ??
    (
      await sql<{ id: string }[]>`
        update iam.contact_points
           set phone_channel = ${input.phoneChannel},
               consent_security_messages_at = case when ${input.consentSecurityMessages} then coalesce(consent_security_messages_at, now()) else null end,
               consent_alerts_at = case when ${input.consentAlerts} then coalesce(consent_alerts_at, now()) else null end
         where user_id = ${input.userId} and kind = ${input.kind} and value_sha256 = ${input.valueSha256} and status = 'unverified'
        returning id`
    )[0]?.id;
  if (contactPointId === undefined) throw new Error('iam.AddContactPoint: contact point row neither inserted nor found');

  // Any earlier live challenge for this point is consumed, so only the newest code can be used (S-03 resend).
  await sql`update iam.contact_point_challenges set consumed_at = now()
             where contact_point_id = ${contactPointId} and consumed_at is null`;
  const ch = await sql<{ id: string }[]>`
    insert into iam.contact_point_challenges (contact_point_id, channel, code_sha256, expires_at)
    values (${contactPointId}, ${input.phoneChannel ?? 'sms'}, ${input.codeSha256},
            now() + make_interval(secs => ${input.ttlSeconds}))
    returning id`;
  const challengeId = ch[0]?.id;
  if (challengeId === undefined) throw new Error('iam.AddContactPoint: challenge row not inserted');
  return { contactPointId, challengeId };
}

export interface LiveChallengeRow extends ChallengeState {
  readonly challengeId: string;
  readonly contactPointId: string;
  readonly channel: 'sms' | 'whatsapp';
  readonly userId: string;
  readonly kind: ContactKind;
  readonly valueSha256: string;
}

/** The newest challenge of a contact point the actor owns (RLS hides other people's points). */
export async function findLiveChallenge(tx: DbTransaction, contactPointId: string): Promise<LiveChallengeRow | null> {
  const rows = await sqlOf(tx)<
    { id: string; contact_point_id: string; channel: 'sms' | 'whatsapp'; code_sha256: string; attempt_count: number; expires_at: Date; consumed_at: Date | null; user_id: string; kind: ContactKind; value_sha256: string }[]
  >`
    select ch.id, ch.contact_point_id, ch.channel, ch.code_sha256, ch.attempt_count, ch.expires_at, ch.consumed_at,
           cp.user_id, cp.kind, cp.value_sha256
      from iam.contact_point_challenges ch
      join iam.contact_points cp on cp.id = ch.contact_point_id
     where ch.contact_point_id = ${contactPointId}
     order by ch.created_at desc
     limit 1`;
  const r = rows[0];
  if (!r) return null;
  return {
    challengeId: r.id,
    contactPointId: r.contact_point_id,
    channel: r.channel,
    codeSha256: r.code_sha256,
    attemptCount: r.attempt_count,
    expiresAt: r.expires_at.toISOString(),
    consumedAt: r.consumed_at === null ? null : r.consumed_at.toISOString(),
    userId: r.user_id,
    kind: r.kind,
    valueSha256: r.value_sha256,
  };
}

export async function countChallengeAttempt(tx: DbTransaction, challengeId: string): Promise<void> {
  await sqlOf(tx)`update iam.contact_point_challenges set attempt_count = attempt_count + 1 where id = ${challengeId}`;
}

/** Marks the point verified and the challenge consumed; returns false when another account took the value first. */
export async function markContactPointVerified(
  tx: DbTransaction,
  challengeId: string,
  contactPointId: string,
  verifiedVia: 'sms_code' | 'whatsapp_code',
): Promise<boolean> {
  const sql = sqlOf(tx);
  await sql`update iam.contact_point_challenges set consumed_at = now() where id = ${challengeId}`;
  const rows = await sql<{ id: string }[]>`
    update iam.contact_points
       set status = 'verified', verified_at = now(), verified_via = ${verifiedVia},
           is_bouncing = false, bouncing_since = null
     where id = ${contactPointId}
       and status = 'unverified'
       and not exists (select 1 from iam.contact_points other
                        where other.kind = contact_points.kind and other.value_sha256 = contact_points.value_sha256
                          and other.status = 'verified' and other.id <> contact_points.id)
    returning id`;
  return rows.length === 1;
}

export interface OwnedContactPoint {
  readonly contactPointId: string;
  readonly userId: string;
  readonly kind: ContactKind;
  readonly status: 'unverified' | 'verified' | 'removed' | 'erased';
  readonly isPrimary: boolean;
  readonly verifiedEmailCount: number;
}

export async function findOwnedContactPoint(tx: DbTransaction, contactPointId: string): Promise<OwnedContactPoint | null> {
  const rows = await sqlOf(tx)<
    { id: string; user_id: string; kind: ContactKind; status: OwnedContactPoint['status']; is_primary: boolean; verified_email_count: number }[]
  >`
    select cp.id, cp.user_id, cp.kind, cp.status, cp.is_primary,
           (select count(*)::int from iam.contact_points e
             where e.user_id = cp.user_id and e.kind = 'email' and e.status = 'verified') as verified_email_count
      from iam.contact_points cp
     where cp.id = ${contactPointId}`;
  const r = rows[0];
  if (!r) return null;
  return { contactPointId: r.id, userId: r.user_id, kind: r.kind, status: r.status, isPrimary: r.is_primary, verifiedEmailCount: r.verified_email_count };
}

export async function markContactPointRemoved(tx: DbTransaction, contactPointId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    update iam.contact_points set status = 'removed', removed_at = now(), is_primary = false
     where id = ${contactPointId} and status in ('unverified','verified')
    returning id`;
  return rows.length === 1;
}

/** `comms.message.bounced` → the address cannot be reached until it is verified again (`35` R-049). */
export async function markContactPointBouncing(tx: DbTransaction, contactPointId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    update iam.contact_points
       set is_bouncing = true, bouncing_since = coalesce(bouncing_since, now())
     where id = ${contactPointId} and status = 'verified' and not is_bouncing
    returning id`;
  return rows.length === 1;
}

/** The contact point an address hash names for one user (22 reports a bounce by address, not by id). */
export async function findContactPointByHash(tx: DbTransaction, kind: ContactKind, valueSha256: string): Promise<{ contactPointId: string; userId: string } | null> {
  const rows = await sqlOf(tx)<{ id: string; user_id: string }[]>`
    select cp.id, cp.user_id from iam.contact_points cp
     where cp.kind = ${kind} and cp.value_sha256 = ${valueSha256} and cp.status = 'verified'
     order by cp.is_primary desc, cp.id limit 1`;
  const r = rows[0];
  return r === undefined ? null : { contactPointId: r.id, userId: r.user_id };
}

export interface ContactPointView {
  readonly contactPointId: string;
  readonly kind: ContactKind;
  readonly valueMasked: string;
  readonly phoneChannel: 'sms' | 'whatsapp' | null;
  readonly isPrimary: boolean;
  readonly status: 'unverified' | 'verified' | 'removed' | 'erased';
  readonly isBouncing: boolean;
  readonly verifiedAt: string | null;
  readonly consentSecurityMessages: boolean;
  readonly consentAlerts: boolean;
}

/** The owner's own contact points, masked (E-09 state, E-50 "How we reach you"). RLS restricts the rows. */
export async function listOwnContactPoints(tx: DbTransaction, mask: (kind: ContactKind, value: string | null) => string): Promise<ContactPointView[]> {
  const rows = await sqlOf(tx)<
    {
      id: string; kind: ContactKind; value_normalised: string | null; phone_channel: 'sms' | 'whatsapp' | null; is_primary: boolean;
      status: ContactPointView['status']; is_bouncing: boolean; verified_at: Date | null;
      consent_security_messages_at: Date | null; consent_alerts_at: Date | null;
    }[]
  >`
    select cp.id, cp.kind, cp.value_normalised, cp.phone_channel, cp.is_primary, cp.status, cp.is_bouncing,
           cp.verified_at, cp.consent_security_messages_at, cp.consent_alerts_at
      from iam.contact_points cp
     where cp.status in ('unverified','verified')
     order by cp.kind, cp.is_primary desc, cp.id`;
  return rows.map((r) => ({
    contactPointId: r.id,
    kind: r.kind,
    valueMasked: mask(r.kind, r.value_normalised),
    phoneChannel: r.phone_channel,
    isPrimary: r.is_primary,
    status: r.status,
    isBouncing: r.is_bouncing,
    verifiedAt: r.verified_at === null ? null : r.verified_at.toISOString(),
    consentSecurityMessages: r.consent_security_messages_at !== null,
    consentAlerts: r.consent_alerts_at !== null,
  }));
}
