/**
 * SQL for the practitioner aggregate, identity, availability, pseudonyms and handles (11 §2.2). Each function takes
 * the transaction it must run in: reads as the actor (RLS) or system, writes inside `ctx.asWriter('profile', …)`.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface PractitionerRow {
  readonly id: string;
  readonly userId: string;
  readonly handle: string | null;
  readonly professionalName: string | null;
  readonly status: 'active' | 'closed';
  readonly profileConfirmedAt: Date | null;
  readonly profileReconfirmedAt: Date | null;
  readonly declaresNoLinkedin: boolean;
  readonly lockVersion: number;
  readonly createdAt: Date;
}

const practitionerCols = (r: Record<string, unknown>): PractitionerRow => ({
  id: r['id'] as string,
  userId: r['user_id'] as string,
  handle: r['handle'] as string | null,
  professionalName: r['professional_name'] as string | null,
  status: r['status'] as 'active' | 'closed',
  profileConfirmedAt: r['profile_confirmed_at'] as Date | null,
  profileReconfirmedAt: r['profile_reconfirmed_at'] as Date | null,
  declaresNoLinkedin: r['declares_no_linkedin'] as boolean,
  lockVersion: r['lock_version'] as number,
  createdAt: r['created_at'] as Date,
});

export async function findPractitioner(tx: DbTransaction, id: string): Promise<PractitionerRow | null> {
  const rows = await sqlOf(tx)`select * from profile.practitioners where id = ${id}`;
  return rows[0] ? practitionerCols(rows[0]) : null;
}

/**
 * Record holders for `GetRecordHolder` (19): user id and the D-69 professional name, plus the legal name only where
 * RLS admits the reader (`profile.practitioner_identities` has an owner-only select policy, so the join yields a
 * legal name to the holder themself and to nobody else).
 */
export async function recordHolders(tx: DbTransaction, ids: readonly string[]): Promise<readonly { id: string; userId: string; professionalName: string | null; legalName: string | null }[]> {
  if (ids.length === 0) return [];
  const rows = await sqlOf(tx)<{ id: string; user_id: string; professional_name: string | null; legal_name: string | null }[]>`
    select p.id, p.user_id, p.professional_name, i.legal_name
      from profile.practitioners p
      left join profile.practitioner_identities i on i.practitioner_id = p.id
     where p.id = any(${ids as string[]}::uuid[])`;
  return rows.map((r) => ({ id: r.id, userId: r.user_id, professionalName: r.professional_name, legalName: r.legal_name }));
}

export async function findPractitionerByUser(tx: DbTransaction, userId: string): Promise<PractitionerRow | null> {
  const rows = await sqlOf(tx)`select * from profile.practitioners where user_id = ${userId}`;
  return rows[0] ? practitionerCols(rows[0]) : null;
}

export async function insertPractitioner(w: DbTransaction, userId: string): Promise<string | null> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into profile.practitioners (user_id) values (${userId}) on conflict (user_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function insertIdentity(w: DbTransaction, practitionerId: string, preferredName: string | null): Promise<void> {
  await sqlOf(w)`insert into profile.practitioner_identities (practitioner_id, preferred_name) values (${practitionerId}, ${preferredName})
    on conflict (practitioner_id) do nothing`;
}

export async function insertAvailability(w: DbTransaction, practitionerId: string, timeZone: string): Promise<void> {
  await sqlOf(w)`insert into profile.availability (practitioner_id, time_zone) values (${practitionerId}, ${timeZone})
    on conflict (practitioner_id) do nothing`;
}

export async function isKnownTimeZone(tx: DbTransaction, timeZone: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select exists (select 1 from pg_catalog.pg_timezone_names where name = ${timeZone}) as ok`;
  return Boolean(rows[0]?.ok);
}

export async function insertLink(w: DbTransaction, practitionerId: string, kind: string, url: string, visibility: string): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into profile.professional_links (practitioner_id, kind, url, visibility) values (${practitionerId}, ${kind}, ${url}, ${visibility}) returning id`;
  return (rows[0] as { id: string }).id;
}

/** Inserts a pseudonym unless one exists for the audience; null when the code collided (caller retries). */
export async function tryInsertPseudonym(w: DbTransaction, practitionerId: string, audience: 'lab_org' | 'referee_network', scopeId: string | null, code: string): Promise<'inserted' | 'exists' | 'collision'> {
  const sql = sqlOf(w);
  const existing = await sql`select 1 from profile.pseudonyms where practitioner_id = ${practitionerId} and audience_type = ${audience}
    and coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${scopeId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`;
  if (existing.length > 0) return 'exists';
  const rows = await sql`
    insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code) values (${practitionerId}, ${audience}, ${scopeId}, ${code})
    on conflict do nothing returning id`;
  return rows.length > 0 ? 'inserted' : 'collision';
}

export async function retirePseudonyms(w: DbTransaction, practitionerId: string): Promise<number> {
  const rows = await sqlOf(w)`update profile.pseudonyms set retired_at = now() where practitioner_id = ${practitionerId} and retired_at is null returning id`;
  return rows.length;
}

export async function pseudonymsFor(tx: DbTransaction, audience: 'lab_org' | 'referee_network', scopeId: string | null, practitionerIds: readonly string[]): Promise<{ practitionerId: string; code: string }[]> {
  const rows = await sqlOf(tx)<{ practitioner_id: string; code: string }[]>`
    select practitioner_id, code from profile.pseudonyms
     where audience_type = ${audience} and practitioner_id = any(${practitionerIds as string[]}::uuid[])
       and coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${scopeId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`;
  return rows.map((r) => ({ practitionerId: r.practitioner_id, code: r.code }));
}

export async function ownPseudonyms(tx: DbTransaction, practitionerId: string): Promise<{ audienceType: string; code: string; retiredAt: Date | null }[]> {
  const rows = await sqlOf(tx)<{ audience_type: string; code: string; retired_at: Date | null }[]>`
    select audience_type, code, retired_at from profile.pseudonyms where practitioner_id = ${practitionerId} order by created_at`;
  return rows.map((r) => ({ audienceType: r.audience_type, code: r.code, retiredAt: r.retired_at }));
}

export async function closePractitioner(w: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.practitioners set status = 'closed', closed_at = now() where id = ${practitionerId} and status = 'active' returning id`;
  return rows.length > 0;
}

export async function setConfirmed(w: DbTransaction, practitionerId: string, reconfirm: boolean): Promise<void> {
  if (reconfirm) await sqlOf(w)`update profile.practitioners set profile_reconfirmed_at = now() where id = ${practitionerId}`;
  else await sqlOf(w)`update profile.practitioners set profile_confirmed_at = coalesce(profile_confirmed_at, now()), profile_reconfirmed_at = null where id = ${practitionerId}`;
}

export async function updatePractitionerFields(w: DbTransaction, practitionerId: string, p: { professionalName?: string | null; declaresNoLinkedin?: boolean }): Promise<void> {
  const sql = sqlOf(w);
  if (p.professionalName !== undefined) await sql`update profile.practitioners set professional_name = ${p.professionalName} where id = ${practitionerId}`;
  if (p.declaresNoLinkedin !== undefined) await sql`update profile.practitioners set declares_no_linkedin = ${p.declaresNoLinkedin} where id = ${practitionerId}`;
}

export async function handleTaken(w: DbTransaction, handle: string, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(w)`select 1 from profile.practitioners where lower(handle) = lower(${handle}) and id <> ${practitionerId}`;
  return rows.length > 0;
}

export async function setHandle(w: DbTransaction, practitionerId: string, handle: string): Promise<void> {
  await sqlOf(w)`update profile.practitioners set handle = ${handle} where id = ${practitionerId}`;
}

// ---- Identity (PII table) -----------------------------------------------------------------------------------------

export interface IdentityRow {
  readonly practitionerId: string;
  readonly preferredName: string | null;
  readonly pronouns: string | null;
  readonly legalName: string | null;
  readonly legalNameLockedAt: Date | null;
  readonly pendingLegalName: string | null;
  readonly countryOfResidence: string | null;
  readonly erasedAt: Date | null;
}

export async function findIdentity(tx: DbTransaction, practitionerId: string): Promise<IdentityRow | null> {
  const rows = await sqlOf(tx)`select * from profile.practitioner_identities where practitioner_id = ${practitionerId}`;
  const r = rows[0];
  return r
    ? {
        practitionerId: r['practitioner_id'] as string,
        preferredName: r['preferred_name'] as string | null,
        pronouns: r['pronouns'] as string | null,
        legalName: r['legal_name'] as string | null,
        legalNameLockedAt: r['legal_name_locked_at'] as Date | null,
        pendingLegalName: r['pending_legal_name'] as string | null,
        countryOfResidence: r['country_of_residence'] as string | null,
        erasedAt: r['erased_at'] as Date | null,
      }
    : null;
}

export async function updateIdentityNames(w: DbTransaction, practitionerId: string, p: { preferredName?: string | null; pronouns?: string | null }): Promise<void> {
  const sql = sqlOf(w);
  if (p.preferredName !== undefined) await sql`update profile.practitioner_identities set preferred_name = ${p.preferredName} where practitioner_id = ${practitionerId}`;
  if (p.pronouns !== undefined) await sql`update profile.practitioner_identities set pronouns = ${p.pronouns} where practitioner_id = ${practitionerId}`;
}

/** Sets an unlocked legal name (E-08); the trigger refuses a locked one (PRF-10). */
export async function setLegalNameUnlocked(w: DbTransaction, practitionerId: string, legalName: string): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.practitioner_identities set legal_name = ${legalName}
    where practitioner_id = ${practitionerId} and legal_name_locked_at is null returning id`;
  return rows.length > 0;
}

/** On an identity pass: prefill the legal name when empty, and lock it (11 §3.4). */
export async function lockLegalName(w: DbTransaction, practitionerId: string, prefill: string | null): Promise<void> {
  await sqlOf(w)`update profile.practitioner_identities
     set legal_name = coalesce(legal_name, ${prefill}), legal_name_locked_at = coalesce(legal_name_locked_at, now())
   where practitioner_id = ${practitionerId}`;
}

export async function setPendingLegalName(w: DbTransaction, practitionerId: string, name: string, reason: string): Promise<void> {
  await sqlOf(w)`update profile.practitioner_identities set pending_legal_name = ${name}, pending_legal_name_reason = ${reason} where practitioner_id = ${practitionerId}`;
}

/** ApplyLegalNameChange: the only writer of a locked legal name (session flag `profile.apply_name_change`). */
export async function applyPendingLegalName(w: DbTransaction, practitionerId: string): Promise<boolean> {
  const sql = sqlOf(w);
  await sql`select set_config('profile.apply_name_change', 'on', true)`;
  const rows = await sql`update profile.practitioner_identities
      set legal_name = pending_legal_name, pending_legal_name = null, pending_legal_name_reason = null, legal_name_locked_at = now()
    where practitioner_id = ${practitionerId} and pending_legal_name is not null returning id`;
  await sql`select set_config('profile.apply_name_change', 'off', true)`;
  return rows.length > 0;
}

export async function setCountryOfResidence(w: DbTransaction, practitionerId: string, country: string): Promise<void> {
  await sqlOf(w)`update profile.practitioner_identities set country_of_residence = ${country} where practitioner_id = ${practitionerId}`;
}

// ---- Availability (C20, PRF-13) -------------------------------------------------------------------------------------

export interface AvailabilityRow {
  readonly practitionerId: string;
  readonly hoursBand: string | null;
  readonly timeZone: string;
  readonly startOn: string | null;
  readonly workingWindowsMask: number | null;
  readonly preferredEngagementTypes: string[];
  readonly lookingPausedUntil: Date | null;
  readonly lookingPausedReason: string | null;
  /** Last change to the row (`availability__set_audit_columns`); the only timestamp availability has, as it is one mutable row with no version history. */
  readonly updatedAt: Date;
  readonly lockVersion: number;
}

export async function findAvailability(tx: DbTransaction, practitionerId: string): Promise<AvailabilityRow | null> {
  const rows = await sqlOf(tx)`select practitioner_id, hours_band, time_zone, to_char(start_on, 'YYYY-MM-DD') as start_on, working_windows_mask,
      preferred_engagement_types, looking_paused_until, looking_paused_reason, updated_at, lock_version
    from profile.availability where practitioner_id = ${practitionerId}`;
  const r = rows[0];
  return r
    ? {
        practitionerId: r['practitioner_id'] as string,
        hoursBand: r['hours_band'] as string | null,
        timeZone: r['time_zone'] as string,
        startOn: r['start_on'] as string | null,
        workingWindowsMask: r['working_windows_mask'] as number | null,
        preferredEngagementTypes: (r['preferred_engagement_types'] as string[]) ?? [],
        lookingPausedUntil: r['looking_paused_until'] as Date | null,
        lookingPausedReason: r['looking_paused_reason'] as string | null,
        updatedAt: r['updated_at'] as Date,
        lockVersion: r['lock_version'] as number,
      }
    : null;
}

/** The owner's private minimum rate (definer function; nobody else reads it). */
export async function myMinimumRate(tx: DbTransaction): Promise<{ minor: bigint; currency: string } | null> {
  const rows = await sqlOf(tx)<{ min_rate_minor: string | null; min_rate_currency: string | null }[]>`select min_rate_minor::text, min_rate_currency from profile.my_minimum_rate()`;
  const r = rows[0];
  return r && r.min_rate_minor !== null && r.min_rate_currency !== null ? { minor: BigInt(r.min_rate_minor), currency: r.min_rate_currency } : null;
}

/** Matching (14) reads the minimum rate as a system actor only. */
export async function minimumRateFor(tx: DbTransaction, practitionerId: string): Promise<{ minor: bigint; currency: string } | null> {
  const rows = await sqlOf(tx)<{ min_rate_minor: string | null; min_rate_currency: string | null }[]>`
    select min_rate_minor::text, min_rate_currency from profile.availability where practitioner_id = ${practitionerId}`;
  const r = rows[0];
  return r && r.min_rate_minor !== null && r.min_rate_currency !== null ? { minor: BigInt(r.min_rate_minor), currency: r.min_rate_currency } : null;
}

export async function updateAvailability(
  w: DbTransaction,
  practitionerId: string,
  a: { hoursBand: string | null; timeZone: string; startOn: string | null; workingWindowsMask: number | null; preferredEngagementTypes: readonly string[] },
): Promise<void> {
  await sqlOf(w)`update profile.availability set hours_band = ${a.hoursBand}, time_zone = ${a.timeZone}, start_on = ${a.startOn},
      working_windows_mask = ${a.workingWindowsMask}, preferred_engagement_types = ${a.preferredEngagementTypes as string[]}
    where practitioner_id = ${practitionerId}`;
}

export async function setMinimumRate(w: DbTransaction, practitionerId: string, minor: bigint | null, currency: string | null): Promise<void> {
  await sqlOf(w)`update profile.availability set min_rate_minor = ${minor === null ? null : minor.toString()}::bigint, min_rate_currency = ${currency}
    where practitioner_id = ${practitionerId}`;
}

export async function setPause(w: DbTransaction, practitionerId: string, until: string | null, reason: string | null): Promise<void> {
  await sqlOf(w)`update profile.availability set looking_paused_until = ${until}, looking_paused_reason = ${reason} where practitioner_id = ${practitionerId}`;
}

export async function expiredPauses(tx: DbTransaction, limit: number): Promise<{ practitionerId: string; until: Date }[]> {
  const rows = await sqlOf(tx)<{ practitioner_id: string; looking_paused_until: Date }[]>`
    select practitioner_id, looking_paused_until from profile.availability where looking_paused_until is not null and looking_paused_until <= now()
    order by looking_paused_until limit ${limit}`;
  return rows.map((r) => ({ practitionerId: r.practitioner_id, until: r.looking_paused_until }));
}

export async function currencyActive(tx: DbTransaction, code: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from platform.currencies where code = ${code} and is_active`;
  return rows.length > 0;
}
