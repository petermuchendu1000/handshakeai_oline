/**
 * Paid qualifications (12 §3.3, §3.5, §4.3): attempt state machine, start guards (attempts, cool-off, open
 * attempt), proposed-band aggregation, result and publication validation. Pure.
 */
import { addDays, onOrBefore } from './dates';
import type { Band, CriterionBands, QualificationCriterion } from './schemas';

export const ATTEMPT_STATUSES = ['in_progress', 'submitted', 'graded', 'result_issued', 'expired', 'withdrawn'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

const ATTEMPT_TRANSITIONS: ReadonlySet<string> = new Set([
  'in_progress>submitted',
  'in_progress>expired',
  'in_progress>withdrawn',
  'submitted>graded',
  'graded>result_issued',
]);

export function canTransitionAttempt(from: AttemptStatus, to: AttemptStatus): boolean {
  return ATTEMPT_TRANSITIONS.has(`${from}>${to}`);
}

export interface PriorAttempt {
  readonly attemptNo: number;
  readonly status: AttemptStatus;
  readonly countsTowardLimit: boolean;
  /** Retake date from the current result of this attempt, if it was not qualified. */
  readonly retakeAvailableOn: string | null;
  readonly outcome: 'qualified' | 'not_qualified' | null;
}

export type StartAttemptRefusal =
  | { reason: 'attempt_already_open' }
  | { reason: 'attempts_exhausted'; maxAttempts: number }
  | { reason: 'cooloff_active'; retakeOn: string };

/**
 * §3.3 guards for `StartQualificationAttempt`: no open attempt, counted attempts below `max_attempts` (expired and
 * withdrawn attempts do not count), cool-off passed since the last not-qualified result.
 */
export function checkStartAttempt(prior: readonly PriorAttempt[], maxAttempts: number, today: string): { ok: true; attemptNo: number } | { ok: false; refusal: StartAttemptRefusal } {
  if (prior.some((a) => a.status === 'in_progress')) return { ok: false, refusal: { reason: 'attempt_already_open' } };
  const counted = prior.filter((a) => a.countsTowardLimit).length;
  if (counted >= maxAttempts) return { ok: false, refusal: { reason: 'attempts_exhausted', maxAttempts } };
  const retake = prior
    .map((a) => a.retakeAvailableOn)
    .filter((d): d is string => d !== null)
    .sort()
    .at(-1);
  if (retake !== undefined && !onOrBefore(retake, today)) return { ok: false, refusal: { reason: 'cooloff_active', retakeOn: retake } };
  const attemptNo = prior.reduce((n, a) => Math.max(n, a.attemptNo), 0) + 1;
  return { ok: true, attemptNo };
}

// ---- Bands -----------------------------------------------------------------------------------------------------

export function rankOf(bands: readonly Band[], code: string): number | null {
  return bands.find((b) => b.code === code)?.rank ?? null;
}

export function codeOfRank(bands: readonly Band[], rank: number): string {
  // The highest band whose rank does not exceed `rank` (bands are ordered by rank, lowest first).
  const sorted = [...bands].sort((a, b) => a.rank - b.rank);
  let chosen = sorted[0] as Band;
  for (const b of sorted) if (b.rank <= rank) chosen = b;
  return chosen.code;
}

/** Median that rounds ties down (12 §4.3 item 4). */
export function lowerMedian(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of nothing');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

export type AggregationMethod = 'median_per_criterion_min_overall' | 'weighted_mean_band';

export interface ProposedBand {
  readonly band: string;
  readonly perCriterion: Readonly<Record<string, string>>;
  readonly method: AggregationMethod;
}

/**
 * Proposed band (12 §4.3 item 4). `median_per_criterion_min_overall`: each criterion's band is the lower median of
 * its bands across included briefs; the overall band is the lowest criterion band. `weighted_mean_band`: criterion
 * bands as above, then the overall band is the weighted mean rank by `weight_bps`, rounded down to a band
 * ([decided in build]: the document names the inputs, not the rounding; rounding down never inflates a result).
 * Returns null when a criterion has no grade (cannot propose).
 */
export function proposeBand(criteria: readonly QualificationCriterion[], grades: readonly CriterionBands[], bands: readonly Band[], method: AggregationMethod): ProposedBand | null {
  if (grades.length === 0 || criteria.length === 0) return null;
  const perCriterionRank = new Map<string, number>();
  for (const c of criteria) {
    const ranks = grades.map((g) => g[c.key]).map((code) => (code === undefined ? null : rankOf(bands, code)));
    if (ranks.some((r) => r === null)) return null;
    perCriterionRank.set(c.key, lowerMedian(ranks as number[]));
  }
  const perCriterion = Object.fromEntries([...perCriterionRank].map(([k, r]) => [k, codeOfRank(bands, r)]));
  let overallRank: number;
  if (method === 'median_per_criterion_min_overall') {
    overallRank = Math.min(...perCriterionRank.values());
  } else {
    const totalWeight = criteria.reduce((n, c) => n + c.weight_bps, 0);
    if (totalWeight <= 0) return null;
    const weighted = criteria.reduce((n, c) => n + (perCriterionRank.get(c.key) as number) * c.weight_bps, 0) / totalWeight;
    overallRank = Math.floor(weighted + 1e-9);
  }
  return { band: codeOfRank(bands, overallRank), perCriterion, method };
}

/** Outcome against the threshold (and an engagement's accepted band, which may be stricter). */
export function meetsBand(bands: readonly Band[], band: string, threshold: string): boolean {
  const r = rankOf(bands, band);
  const t = rankOf(bands, threshold);
  return r !== null && t !== null && r >= t;
}

// ---- Band scheme validation (PublishScoreBandScheme) -------------------------------------------------------------

export function validateBandScheme(bands: readonly Band[]): string | null {
  if (bands.length < 2) return 'at_least_two_bands';
  if (new Set(bands.map((b) => b.code)).size !== bands.length) return 'codes_not_unique';
  if (new Set(bands.map((b) => b.rank)).size !== bands.length) return 'ranks_not_unique';
  return null;
}

// ---- Version publication (12 §3.5) -------------------------------------------------------------------------------

export interface PublishCheckInput {
  readonly format: 'written' | 'conversation';
  readonly criteria: readonly QualificationCriterion[];
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly rateCardValid: boolean;
  readonly standardVersionState: 'live' | 'scheduled' | 'other' | 'none';
  readonly bandSchemePublished: boolean;
  readonly thresholdInScheme: boolean;
  readonly proctoring: 'none' | 'client_required_disclosed';
  readonly proctoringAllowed: boolean;
  readonly publishedBy: string;
  readonly approvedBy: string;
  readonly aggregationMethod: AggregationMethod;
}

export type PublishRefusal =
  | 'rate_card_required'
  | 'standard_version_not_live'
  | 'criteria_invalid'
  | 'band_scheme_invalid'
  | 'same_person_cannot_approve'
  | 'proctoring_not_allowed';

export function checkPublish(input: PublishCheckInput): PublishRefusal | null {
  if (input.approvedBy === input.publishedBy) return 'same_person_cannot_approve';
  if (!input.rateCardValid) return 'rate_card_required';
  if (input.format === 'written' && input.standardVersionState !== 'live' && input.standardVersionState !== 'scheduled') return 'standard_version_not_live';
  if (input.criteria.length < 2 || input.criteria.length > 6) return 'criteria_invalid';
  if (new Set(input.criteria.map((c) => c.key)).size !== input.criteria.length) return 'criteria_invalid';
  if (input.criteria.some((c) => c.clause_ids.length === 0)) return 'criteria_invalid';
  if (input.aggregationMethod === 'weighted_mean_band' && input.criteria.reduce((n, c) => n + c.weight_bps, 0) !== 10_000) return 'criteria_invalid';
  if (!(input.estimateMinSeconds > 0 && input.estimateMaxSeconds >= input.estimateMinSeconds)) return 'criteria_invalid';
  if (!input.bandSchemePublished || !input.thresholdInScheme) return 'band_scheme_invalid';
  if (input.proctoring !== 'none' && !input.proctoringAllowed) return 'proctoring_not_allowed';
  return null;
}

// ---- Result issue (12 §3.3, VET-1, VET-7) --------------------------------------------------------------------------

export interface IssueCriterionInput {
  readonly key: string;
  readonly bandCode: string;
  readonly reason: string;
}

export type IssueRefusal = 'criterion_reason_required' | 'band_override_reason_required' | 'criteria_invalid';

/** One reason per criterion of the pinned version; an override reason when the band differs from the proposal. */
export function checkIssue(criteria: readonly QualificationCriterion[], given: readonly IssueCriterionInput[], bands: readonly Band[], band: string, proposed: string, overrideReason: string | null): IssueRefusal | null {
  const keys = new Set(criteria.map((c) => c.key));
  if (given.length !== keys.size || given.some((g) => !keys.has(g.key)) || new Set(given.map((g) => g.key)).size !== given.length) return 'criteria_invalid';
  if (given.some((g) => rankOf(bands, g.bandCode) === null) || rankOf(bands, band) === null) return 'criteria_invalid';
  if (given.some((g) => g.reason.trim().length === 0)) return 'criterion_reason_required';
  if (band !== proposed && (overrideReason === null || overrideReason.trim().length === 0)) return 'band_override_reason_required';
  return null;
}

/** Dates on an issued result (12 §2.2): challenge window, retake date (not qualified, attempts left), validity. */
export function resultDates(input: {
  today: string;
  challengeWindowDays: number;
  outcome: 'qualified' | 'not_qualified';
  attemptsLeft: number;
  cooloffDays: number;
  validForDays: number | null;
}): { challengeDeadlineOn: string; retakeAvailableOn: string | null; validUntil: string | null } {
  return {
    challengeDeadlineOn: addDays(input.today, input.challengeWindowDays),
    retakeAvailableOn: input.outcome === 'not_qualified' && input.attemptsLeft > 0 ? addDays(input.today, input.cooloffDays) : null,
    validUntil: input.outcome === 'qualified' && input.validForDays !== null ? addDays(input.today, input.validForDays) : null,
  };
}
