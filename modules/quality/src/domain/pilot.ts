/**
 * Pilot rounds (16 §3.9, §4.7): exit criteria are judged on the confidence interval, not the point estimate:
 * `met` when the whole interval satisfies the target, `not_met` when the whole interval fails it, otherwise
 * `not_measurable` ("inconclusive at n = …").
 */
export type CriterionStatus = 'met' | 'not_met' | 'not_measurable';

export interface CriterionTarget {
  readonly op: 'gte' | 'lte';
  readonly value: number;
}

export interface Observed {
  readonly value: number | null;
  readonly ciLow: number | null;
  readonly ciHigh: number | null;
  readonly n: number;
}

export function evaluateCriterion(target: CriterionTarget, observed: Observed | null): CriterionStatus {
  if (!observed || observed.value === null) return 'not_measurable';
  const low = observed.ciLow ?? observed.value;
  const high = observed.ciHigh ?? observed.value;
  // Without an interval only a measured value with no uncertainty (counts, manual) decides.
  if (observed.ciLow === null || observed.ciHigh === null) {
    if (observed.n <= 0) return 'not_measurable';
  }
  if (target.op === 'gte') {
    if (low >= target.value) return 'met';
    if (high < target.value) return 'not_met';
    return 'not_measurable';
  }
  if (high <= target.value) return 'met';
  if (low > target.value) return 'not_met';
  return 'not_measurable';
}

export const PILOT_DECISIONS = ['go', 'revise', 'stop'] as const;
export type PilotDecision = (typeof PILOT_DECISIONS)[number];
export const PILOT_NOTE_MIN_CHARS = 20;
