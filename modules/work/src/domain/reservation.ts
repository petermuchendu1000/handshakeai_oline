/**
 * Reservation rules (15 §4.1, §4.6.1, §4.7, X12, I11). Pure: the command gathers the facts (the eligibility
 * projection, 18's restrictions read synchronously, 25's Protected settings, 13's pinned Standard, 17's rate card)
 * and these functions decide. Everything fails closed (AP11): a missing fact refuses, it never permits.
 */
import { addSeconds, compareInstants, secondsBetween, type Instant } from '@pantheons/kernel';
import type { Purpose } from './machines';

export interface EligibilityFacts {
  readonly placementStatus: 'active' | 'ended' | 'none';
  readonly placementId: string | null;
  readonly readyAt: Instant | null;
  /** Last day reservations are allowed (ending notice, 35 R-047), as an instant at the end of that day. */
  readonly endsAt: Instant | null;
  readonly projectPaused: boolean;
  readonly protectiveLockActive: boolean;
  readonly updatedAt: Instant;
}

export interface RestrictionFacts {
  /** Read synchronously from `standing.GetActiveRestrictions` (35 R-096). */
  readonly blocksNewBriefs: boolean;
  readonly restrictionIds: readonly string[];
}

export type EligibilityRefusal = 'NOT_ELIGIBLE' | 'RESTRICTED' | 'PROJECT_PAUSED';

/**
 * May the practitioner reserve on this engagement now? Production pools need a placement that finished
 * onboarding (`ready_at`, 35 R-040); training and calibration pools need only a started one. A protective lock
 * (35 R-043) refuses like a pause would, without saying more than "not eligible".
 */
export function checkEligibility(
  facts: EligibilityFacts | null,
  restrictions: RestrictionFacts | null,
  purpose: Purpose,
  now: Instant,
): { ok: true } | { ok: false; reason: EligibilityRefusal } {
  if (restrictions === null) return { ok: false, reason: 'RESTRICTED' };
  if (restrictions.blocksNewBriefs) return { ok: false, reason: 'RESTRICTED' };
  if (facts === null || facts.placementStatus !== 'active' || facts.placementId === null) return { ok: false, reason: 'NOT_ELIGIBLE' };
  if (facts.protectiveLockActive) return { ok: false, reason: 'NOT_ELIGIBLE' };
  if (facts.projectPaused) return { ok: false, reason: 'PROJECT_PAUSED' };
  if (purpose === 'production' && facts.readyAt === null) return { ok: false, reason: 'NOT_ELIGIBLE' };
  if (facts.endsAt !== null && compareInstants(now, facts.endsAt) >= 0) return { ok: false, reason: 'NOT_ELIGIBLE' };
  return { ok: true };
}

/** Is the projection too old to trust on its own (`work.eligibility_max_staleness_seconds`, §4.1 step 2)? */
export function isProjectionStale(updatedAt: Instant, now: Instant, maxStalenessSeconds: number): boolean {
  return secondsBetween(updatedAt, now) > maxStalenessSeconds;
}

export interface ProtectedSettings {
  readonly optedIn: boolean;
  readonly categories: readonly string[] | null;
  readonly capReached: boolean;
}

/**
 * X12 / C14: a Protected item is offered only to someone who opted in (to its category when categories are
 * given) and is under the exposure cap. Settings unknown (25's query failed) → not offered.
 */
export function protectedItemAllowed(category: string | null, settings: ProtectedSettings | null): 'allowed' | 'opt_in_required' | 'cap_reached' {
  if (category === null) return 'allowed';
  if (settings === null || !settings.optedIn) return 'opt_in_required';
  if (settings.categories !== null && settings.categories.length > 0 && !settings.categories.includes(category)) return 'opt_in_required';
  if (settings.capReached) return 'cap_reached';
  return 'allowed';
}

/** `reserved_until` after activity: last activity plus the reservation window (D-48; §4.7). */
export function slideReservation(lastActivityAt: Instant, windowMinutes: number): Instant {
  return addSeconds(lastActivityAt, windowMinutes * 60);
}

/** Qualification briefs are held for days, not minutes (E-12 "Resume any time in the next 7 days"). */
export function qualificationReservationUntil(reservedAt: Instant, days: number): Instant {
  return addSeconds(reservedAt, days * 86_400);
}

export function isReservationLapsed(b: { reservedUntil: Instant; reservationFrozenAt: Instant | null }, now: Instant): boolean {
  return b.reservationFrozenAt === null && compareInstants(b.reservedUntil, now) < 0;
}

/** Briefs expiring within the warning window (`work.reservation_warning_minutes`) get the "Keep holding" toast. */
export function isInWarningWindow(b: { reservedUntil: Instant; reservationFrozenAt: Instant | null }, now: Instant, warningMinutes: number): boolean {
  if (b.reservationFrozenAt !== null) return false;
  const left = secondsBetween(now, b.reservedUntil);
  return left > 0 && left <= warningMinutes * 60;
}

/** On unpause, a frozen reservation is shifted by the paused duration (§4.7). */
export function unfreezeReservation(reservedUntil: Instant, frozenAt: Instant, now: Instant): Instant {
  return addSeconds(reservedUntil, Math.max(0, Math.floor(secondsBetween(frozenAt, now))));
}

export interface LateOfflineFacts {
  readonly clientSubmittedAt: Instant;
  readonly receivedAt: Instant;
  readonly lastActivityAt: Instant;
  readonly returnedAt: Instant;
  readonly lastHeartbeatAt: Instant | null;
  readonly reservedUntilAtReturn: Instant;
  readonly draftHashMatches: boolean;
}

/**
 * §4.6.1: a queued submission whose brief went back to the queue while the practitioner was offline is accepted
 * (flagged `is_late_offline`) only when every rule holds.
 */
export function lateOfflinePlausible(f: LateOfflineFacts, graceMinutes: number, maxAgeHours: number): boolean {
  if (!f.draftHashMatches) return false;
  if (compareInstants(f.clientSubmittedAt, f.lastActivityAt) < 0) return false;
  if (compareInstants(f.clientSubmittedAt, f.receivedAt) > 0) return false;
  const withinGrace = compareInstants(f.clientSubmittedAt, addSeconds(f.returnedAt, graceMinutes * 60)) <= 0;
  const workingWhenLost = f.lastHeartbeatAt !== null && compareInstants(f.lastHeartbeatAt, f.reservedUntilAtReturn) <= 0;
  if (!withinGrace && !workingWhenLost) return false;
  return secondsBetween(f.clientSubmittedAt, f.receivedAt) <= maxAgeHours * 3600;
}

/** Seed for the per-brief order randomisation (§2.3.4): derived from the brief ID, so it is stable. */
export function orderSeed(briefId: string): number {
  let h = 2166136261;
  for (let i = 0; i < briefId.length; i += 1) {
    h ^= briefId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic Fisher–Yates over a seed (mulberry32), so the practitioner and the Referee see one order. */
export function seededOrder<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
