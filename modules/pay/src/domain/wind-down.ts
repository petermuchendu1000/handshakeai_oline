/**
 * Wind-down pay, formula `wd_v1` (C2, D-27; 17 §2.2.3 wind_down_calculations, §4.10; 35 R-102, R-103, R-105).
 *   shortfall_days            = max(notice_days_required − notice_days_given, 0)            (calendar days)
 *   expected_seconds_per_week = offer | trailing 4-week average | higher of both            (C2.wind_down_expected_hours_rule)
 *   shortfall_expected_seconds = (expected_seconds_per_week × shortfall_days × reduction + 3) / 7,
 *                                reduction = hours_reduction_bps / 10000 (1 for a full ending)
 *   amount_minor              = (locked_rate_minor × shortfall_expected_seconds + 1800) / 3600
 * The notice amount is a floor (R-102): accrual pays max(promised, recomputed); a lower recomputation changes nothing.
 * Pure and deterministic: `calculationInputs` is the canonical object hashed into `calculation_sha256`.
 */
import { hourlyEquivalent } from './pricing';

export type ExpectedHoursRule = 'offer_hours' | 'trailing_4_week_average' | 'higher_of';
export type WindDownMode = 'notice' | 'projection' | 'example';

export interface WindDownInputs {
  readonly mode: WindDownMode;
  readonly asOf: string;
  readonly noticeDaysRequired: number;
  readonly noticeDaysGiven: number;
  /** Partial ending (D-03): share of hours lost, 1..10000; null = full ending. */
  readonly hoursReductionBps: number | null;
  readonly expectedHoursRule: ExpectedHoursRule;
  readonly expectedHoursRuleVersion: number;
  readonly offerSecondsPerWeek: number;
  /** This placement's paid seconds over the last 28 days, ÷ 4 (17 §2.2.3). */
  readonly trailingSecondsPerWeek: number;
  /** Hourly locked rate; per-unit placements pass the unit rate and estimate so the hourly equivalent is used (R-105). */
  readonly lockedRateMinor: bigint;
  readonly lockedRateUnit: 'hour' | 'brief' | 'item' | 'review' | 'module' | 'unit';
  readonly unitEstimateMinSeconds: number | null;
  readonly unitEstimateMaxSeconds: number | null;
  readonly currency: string;
  /** Projection mode only (SOW clause): planned panel size multiplies the per-placement amount. */
  readonly panelSize?: number;
}

export interface WindDownResult {
  readonly formulaVersion: 'wd_v1';
  readonly shortfallDays: number;
  readonly expectedSecondsPerWeek: number;
  readonly shortfallExpectedSeconds: bigint;
  readonly hourlyRateMinor: bigint;
  readonly amountMinor: bigint;
  /** Projection and example amounts are estimates, never accrued and never input to a notice (R-103). */
  readonly isEstimate: boolean;
  readonly totalMinor: bigint;
}

export class WindDownError extends RangeError {}

function nonNegInt(name: string, v: number): void {
  if (!Number.isInteger(v) || v < 0) throw new WindDownError(`${name} must be a non-negative integer`);
}

export function expectedSecondsPerWeek(rule: ExpectedHoursRule, offer: number, trailing: number): number {
  switch (rule) {
    case 'offer_hours':
      return offer;
    case 'trailing_4_week_average':
      return trailing;
    case 'higher_of':
      return Math.max(offer, trailing);
  }
}

export function calculateWindDown(i: WindDownInputs): WindDownResult {
  nonNegInt('noticeDaysRequired', i.noticeDaysRequired);
  nonNegInt('noticeDaysGiven', i.noticeDaysGiven);
  nonNegInt('offerSecondsPerWeek', i.offerSecondsPerWeek);
  nonNegInt('trailingSecondsPerWeek', i.trailingSecondsPerWeek);
  if (i.hoursReductionBps !== null && (!Number.isInteger(i.hoursReductionBps) || i.hoursReductionBps < 1 || i.hoursReductionBps > 10000)) {
    throw new WindDownError('hoursReductionBps is 1..10000 or null');
  }
  if (i.lockedRateMinor <= 0n) throw new WindDownError('the locked rate is positive');
  let hourly = i.lockedRateMinor;
  if (i.lockedRateUnit !== 'hour') {
    const eq = hourlyEquivalent(i.lockedRateMinor, i.unitEstimateMinSeconds, i.unitEstimateMaxSeconds);
    if (eq === null) throw new WindDownError('a per-unit placement needs the card estimate for its hourly equivalent (R-105)');
    hourly = eq;
  }
  const shortfallDays = Math.max(i.noticeDaysRequired - i.noticeDaysGiven, 0);
  const expected = expectedSecondsPerWeek(i.expectedHoursRule, i.offerSecondsPerWeek, i.trailingSecondsPerWeek);
  const reduction = BigInt(i.hoursReductionBps ?? 10000);
  const shortfallExpected = (BigInt(expected) * BigInt(shortfallDays) * reduction / 10000n + 3n) / 7n;
  const amount = (hourly * shortfallExpected + 1800n) / 3600n;
  const panel = BigInt(i.mode === 'projection' ? Math.max(1, i.panelSize ?? 1) : 1);
  return {
    formulaVersion: 'wd_v1',
    shortfallDays,
    expectedSecondsPerWeek: expected,
    shortfallExpectedSeconds: shortfallExpected,
    hourlyRateMinor: hourly,
    amountMinor: amount,
    isEstimate: i.mode !== 'notice',
    totalMinor: amount * panel,
  };
}

/** The canonical object hashed into `calculation_sha256` (inputs + result; stable key order via canonicalJson). */
export function calculationInputs(i: WindDownInputs, r: WindDownResult): Record<string, unknown> {
  return {
    formula_version: r.formulaVersion,
    mode: i.mode,
    as_of: i.asOf,
    notice_days_required: i.noticeDaysRequired,
    notice_days_given: i.noticeDaysGiven,
    hours_reduction_bps: i.hoursReductionBps,
    expected_hours_rule: i.expectedHoursRule,
    expected_hours_rule_version: i.expectedHoursRuleVersion,
    offer_seconds_per_week: i.offerSecondsPerWeek,
    trailing_seconds_per_week: i.trailingSecondsPerWeek,
    locked_rate_minor: i.lockedRateMinor.toString(),
    locked_rate_unit: i.lockedRateUnit,
    currency: i.currency,
    shortfall_days: r.shortfallDays,
    expected_seconds_per_week: r.expectedSecondsPerWeek,
    shortfall_expected_seconds: r.shortfallExpectedSeconds.toString(),
    hourly_rate_minor: r.hourlyRateMinor.toString(),
    amount_minor: r.amountMinor.toString(),
  };
}

export interface WindDownAccrualPlan {
  /** Amount of the main `wind_down` line (the notice amount, the floor). */
  readonly baseMinor: bigint;
  /** Top-up line when the recomputation is higher (R-102). */
  readonly topUpMinor: bigint;
  readonly mismatch: boolean;
}

/** AccrueWindDown (17 §4.10 item 2): never less than the practitioner was told. */
export function windDownAccrual(promisedMinor: bigint | null, recomputedMinor: bigint): WindDownAccrualPlan {
  if (promisedMinor === null) return { baseMinor: recomputedMinor, topUpMinor: 0n, mismatch: false };
  if (recomputedMinor > promisedMinor) return { baseMinor: promisedMinor, topUpMinor: recomputedMinor - promisedMinor, mismatch: true };
  return { baseMinor: promisedMinor, topUpMinor: 0n, mismatch: recomputedMinor !== promisedMinor };
}

/**
 * An amended notice (17 §4.10 item 4): an increase accrues the delta; a reduction or withdrawal supersedes the unpaid
 * line only with the practitioner's agreement DR (R-060); otherwise the notice stands.
 */
export function amendmentEffect(previousMinor: bigint, amendedMinor: bigint, hasAgreementDr: boolean): { kind: 'delta'; deltaMinor: bigint } | { kind: 'supersede'; newMinor: bigint } | { kind: 'none' } {
  if (amendedMinor > previousMinor) return { kind: 'delta', deltaMinor: amendedMinor - previousMinor };
  if (amendedMinor < previousMinor && hasAgreementDr) return { kind: 'supersede', newMinor: amendedMinor };
  return { kind: 'none' };
}
