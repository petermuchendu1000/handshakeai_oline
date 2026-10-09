/**
 * Pricing of paid time and units (17 §4.1, C1, C3, C14, C18). Pure: the command reads the card, the placement terms
 * and the session facts, and this decides the lines. Rates only rise: placement work is priced at the higher of the
 * session's rate snapshot and the locked rate (35 R-046); the cap is the method's published cap (C1).
 */
import { bpsOf, hourlyAmount, maxBig } from './money';
import type { LineType, PaySubject, RateUnit } from './types';

export interface CardTerms {
  readonly rateCardId: string;
  readonly rateMethodVersionId: string;
  readonly rateMinor: bigint;
  readonly rateUnit: RateUnit;
  readonly currency: string;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly capSeconds: number | null;
  readonly overrunCapKind: 'multiple_of_estimate_max' | 'fixed_per_subject';
  readonly overrunCapMultipleBps: number | null;
  readonly protectedPremiumBps: number;
  readonly unitOverrunRule: 'hourly_equivalent_to_cap' | 'none';
}

export type SessionSubjectType = 'brief' | 'review' | 'training_module' | 'calibration_round' | 'screening_conversation';

/** The time line type a closed session accrues (17 §4.1 items 1–2; review sessions → review_time, R-038). */
export function timeLineTypeFor(subjectType: SessionSubjectType, paySubject: PaySubject): LineType {
  switch (subjectType) {
    case 'review':
      return 'review_time';
    case 'training_module':
      return 'training_time';
    case 'calibration_round':
      return 'calibration_time';
    case 'screening_conversation':
      return 'screening_time';
    case 'brief':
      if (paySubject === 'qualification') return 'qualification_time';
      if (paySubject === 'calibration') return 'calibration_time';
      if (paySubject === 'training') return 'training_time';
      if (paySubject === 'standby') return 'standby_time';
      return 'brief_time';
  }
}

/** The source type recorded on a time line (03 §6.5): sessions price as `work_session`. */
export function sourceTypeForSession(): 'work_session' {
  return 'work_session';
}

/**
 * The published C1 cap in seconds (17 §4.1 item 3): `multiple_of_estimate_max` × `estimate_max_seconds`, or the
 * card's fixed cap. No estimate and no fixed cap means no cap: every credited second is paid (C1).
 */
export function capSecondsFor(card: Pick<CardTerms, 'overrunCapKind' | 'overrunCapMultipleBps' | 'capSeconds'>, estimateMaxSeconds: number | null): number | null {
  if (card.overrunCapKind === 'fixed_per_subject') return card.capSeconds;
  if (estimateMaxSeconds === null || card.overrunCapMultipleBps === null) return card.capSeconds;
  return Math.floor((estimateMaxSeconds * card.overrunCapMultipleBps) / 10000);
}

/** `paid = min(credited, cap)` (PAY-I8). */
export function paidSecondsFor(creditedSeconds: number, capSeconds: number | null): number {
  if (!Number.isInteger(creditedSeconds) || creditedSeconds < 0) throw new RangeError('credited seconds are a non-negative integer');
  return capSeconds === null ? creditedSeconds : Math.min(creditedSeconds, capSeconds);
}

/** C3: the rate is the higher of the snapshot and the placement's locked rate; a lock above the snapshot is flagged. */
export function effectiveRate(snapshotMinor: bigint, lockedMinor: bigint | null): { rateMinor: bigint; belowLock: boolean } {
  if (lockedMinor === null) return { rateMinor: snapshotMinor, belowLock: false };
  return { rateMinor: maxBig(snapshotMinor, lockedMinor), belowLock: snapshotMinor < lockedMinor };
}

/**
 * Hourly equivalent of a per-unit rate: unit rate × 3600 ÷ midpoint of the card's estimate range (35 R-105, W-01).
 * Null when the card states no estimate.
 */
export function hourlyEquivalent(unitRateMinor: bigint, estimateMinSeconds: number | null, estimateMaxSeconds: number | null): bigint | null {
  if (estimateMaxSeconds === null) return null;
  const min = estimateMinSeconds ?? estimateMaxSeconds;
  const mid2 = BigInt(min + estimateMaxSeconds); // twice the midpoint
  if (mid2 <= 0n) return null;
  return (unitRateMinor * 3600n * 2n + mid2 / 2n) / mid2;
}

export interface PricedLine {
  readonly lineType: LineType;
  readonly rateMinor: bigint | null;
  readonly rateUnit: RateUnit | null;
  readonly loggedSeconds: number | null;
  readonly paidSeconds: number | null;
  readonly capSeconds: number | null;
  readonly units: number | null;
  readonly premiumBps: number | null;
  readonly amountMinor: bigint;
  /** Index into the returned list of the line this one is computed from (premium, top-up). */
  readonly baseIndex: number | null;
  readonly explanationCode: string | null;
}

export interface SessionPricingInput {
  readonly subjectType: SessionSubjectType;
  readonly paySubject: PaySubject;
  readonly creditedSeconds: number;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly isProtected: boolean;
  readonly card: CardTerms;
  /** Session rate snapshot (from the reservation quote); defaults to the card rate. */
  readonly snapshotRateMinor: bigint | null;
  /** Placement locked rate at `closed_at` in the card's unit, when the work belongs to a placement (C3). */
  readonly lockedRateMinor: bigint | null;
  /** The unit amount already accrued for this brief by AccrueUnitPay, for the overrun top-up (W-01). */
  readonly unitAmountMinor: bigint | null;
}

export interface SessionPricing {
  readonly lines: readonly PricedLine[];
  readonly rateBelowLock: boolean;
}

/**
 * Lines for one closed work session (17 §4.1 items 2–3). Hourly cards: one time line at the effective rate for the
 * capped seconds. Per-unit cards: no time line (the unit line accrues on submission) but an `overrun_top_up` when
 * credited time runs past the estimate and the method pays the hourly equivalent to the cap. Protected work adds a
 * `protected_premium` line on the base (C14).
 */
export function priceSession(input: SessionPricingInput): SessionPricing {
  const { card } = input;
  const estimateMax = input.estimateMaxSeconds ?? card.estimateMaxSeconds;
  const estimateMin = input.estimateMinSeconds ?? card.estimateMinSeconds;
  const cap = capSecondsFor(card, estimateMax);
  const snapshot = input.snapshotRateMinor ?? card.rateMinor;
  const { rateMinor, belowLock } = effectiveRate(snapshot, input.lockedRateMinor);
  const lines: PricedLine[] = [];
  if (card.rateUnit === 'hour') {
    const paid = paidSecondsFor(input.creditedSeconds, cap);
    lines.push({
      lineType: timeLineTypeFor(input.subjectType, input.paySubject),
      rateMinor,
      rateUnit: 'hour',
      loggedSeconds: input.creditedSeconds,
      paidSeconds: paid,
      capSeconds: cap,
      units: null,
      premiumBps: null,
      amountMinor: hourlyAmount(rateMinor, paid),
      baseIndex: null,
      explanationCode: explanationFor(input.creditedSeconds, estimateMax, cap),
    });
  } else if (card.unitOverrunRule === 'hourly_equivalent_to_cap' && estimateMax !== null && input.creditedSeconds > estimateMax) {
    const equivalent = hourlyEquivalent(rateMinor, estimateMin, estimateMax);
    if (equivalent !== null) {
      const paid = paidSecondsFor(input.creditedSeconds, cap);
      const hourlyTotal = hourlyAmount(equivalent, paid);
      const unitAmount = input.unitAmountMinor ?? rateMinor;
      const topUp = hourlyTotal > unitAmount ? hourlyTotal - unitAmount : 0n;
      if (topUp > 0n) {
        lines.push({
          lineType: 'overrun_top_up',
          rateMinor: equivalent,
          rateUnit: 'hour',
          loggedSeconds: input.creditedSeconds,
          paidSeconds: paid,
          capSeconds: cap,
          units: null,
          premiumBps: null,
          amountMinor: topUp,
          baseIndex: null,
          explanationCode: 'paid_hourly_equivalent_to_cap',
        });
      }
    }
  }
  if (input.isProtected && card.protectedPremiumBps > 0) {
    const baseIndex = lines.findIndex((l) => l.lineType !== 'protected_premium');
    const base = baseIndex >= 0 ? lines[baseIndex] : undefined;
    if (base && base.amountMinor > 0n) {
      const premium = bpsOf(base.amountMinor, card.protectedPremiumBps);
      if (premium > 0n) {
        lines.push({
          lineType: 'protected_premium',
          rateMinor: null,
          rateUnit: null,
          loggedSeconds: null,
          paidSeconds: null,
          capSeconds: null,
          units: null,
          premiumBps: card.protectedPremiumBps,
          amountMinor: premium,
          baseIndex,
          explanationCode: 'protected_premium',
        });
      }
    }
  }
  return { lines, rateBelowLock: belowLock };
}

/** E-30 rule note key for a time line. */
export function explanationFor(creditedSeconds: number, estimateMaxSeconds: number | null, capSeconds: number | null): string | null {
  if (capSeconds !== null && creditedSeconds > capSeconds) return 'paid_to_cap';
  if (estimateMaxSeconds !== null && creditedSeconds > estimateMaxSeconds) return 'paid_actual_to_cap';
  return 'paid_actual_time';
}

/** A per-unit line (17 §4.1 item 3, `AccrueUnitPay`): units × the effective unit rate. */
export function priceUnits(card: CardTerms, units: number, snapshotRateMinor: bigint | null, lockedRateMinor: bigint | null): { line: PricedLine; rateBelowLock: boolean } {
  if (!Number.isInteger(units) || units <= 0) throw new RangeError('units are a positive integer');
  const { rateMinor, belowLock } = effectiveRate(snapshotRateMinor ?? card.rateMinor, lockedRateMinor);
  return {
    rateBelowLock: belowLock,
    line: {
      lineType: 'brief_unit',
      rateMinor,
      rateUnit: card.rateUnit,
      loggedSeconds: null,
      paidSeconds: null,
      capSeconds: null,
      units,
      premiumBps: null,
      amountMinor: rateMinor * BigInt(units),
      baseIndex: null,
      explanationCode: 'paid_per_unit',
    },
  };
}

/** A fixed paid unit (17 §4.1 item 6b, R-111): one unit at the card rate. */
export function priceFixedUnit(card: CardTerms): PricedLine {
  return {
    lineType: 'fixed_unit',
    rateMinor: card.rateMinor,
    rateUnit: card.rateUnit,
    loggedSeconds: null,
    paidSeconds: null,
    capSeconds: null,
    units: 1,
    premiumBps: null,
    amountMinor: card.rateMinor,
    baseIndex: null,
    explanationCode: 'paid_fixed_unit',
  };
}

/** Outage credit (17 §4.1 item 6a): the credited seconds at the session's hourly rate, uncapped (D-35). */
export function priceOutageCredit(rateMinor: bigint, creditedSeconds: number): PricedLine {
  return {
    lineType: 'outage_credit',
    rateMinor,
    rateUnit: 'hour',
    loggedSeconds: creditedSeconds,
    paidSeconds: creditedSeconds,
    capSeconds: null,
    units: null,
    premiumBps: null,
    amountMinor: hourlyAmount(rateMinor, creditedSeconds),
    baseIndex: null,
    explanationCode: 'outage_credit',
  };
}

export type SubmittedTimePolicy = 'on_submission' | 'on_acceptance';

/**
 * First event of a new line (17 §4.1 item 4): `submitted` only for brief time and units under `on_acceptance`;
 * everything else (qualification regardless of result, C1) is accepted on accrual.
 */
export function firstStatusFor(lineType: LineType, policy: SubmittedTimePolicy): 'submitted' | 'accepted' {
  if (policy === 'on_acceptance' && (lineType === 'brief_time' || lineType === 'brief_unit' || lineType === 'overrun_top_up')) return 'submitted';
  return 'accepted';
}

/** Billable class for the lab invoicing linkage (17 §4.16 item 1). */
export function billableClassFor(lineType: LineType, onClientEngagement: boolean, windDownBilling?: 'absorbed' | 'billed_at_cost'): 'billable' | 'non_billable' | 'billed_at_cost' | 'absorbed' {
  switch (lineType) {
    case 'wind_down':
      return windDownBilling ?? 'absorbed';
    case 'late_credit':
    case 'referral_bonus':
    case 'adjustment_credit':
    case 'adjustment_debit':
    case 'outage_credit':
      return 'non_billable';
    case 'qualification_time':
    case 'screening_time':
      return onClientEngagement ? 'billable' : 'absorbed';
    default:
      return onClientEngagement ? 'billable' : 'absorbed';
  }
}
