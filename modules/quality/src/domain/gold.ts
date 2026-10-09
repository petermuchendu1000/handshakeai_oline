/**
 * Gold sets (16 §3.6, §3.7, §4.5): adjudicator consensus, pairwise adjudicator agreement, the dispute rule GD-1 and
 * the canonical content hash of a published version.
 */
import { canonicalJson } from './agreement';
import { sha256Hex } from './crypto';
import type { RatingValue } from './stats/krippendorff';
import { wilson } from './stats/proportion';

export interface Adjudication {
  readonly adjudicatorUserId: string;
  readonly role: 'referee' | 'standards_author' | 'lab_reference';
  readonly round: 'initial' | 're_adjudication';
  readonly values: Readonly<Record<string, RatingValue>>;
}

export type AdjudicationOutcome =
  | { readonly kind: 'pending'; readonly have: number; readonly need: number }
  | { readonly kind: 'consensus'; readonly values: Record<string, RatingValue>; readonly agreementBps: number }
  | { readonly kind: 'needs_standards_author'; readonly agreementBps: number }
  | { readonly kind: 'resolved_by_standards_author'; readonly values: Record<string, RatingValue>; readonly agreementBps: number }
  | { readonly kind: 'lab_reference_disputed'; readonly values: Record<string, RatingValue>; readonly agreementBps: number };

/** Observed pairwise agreement among adjudicators: share of (pair, unit) comparisons that are equal. */
export function pairwiseAgreementBps(sets: readonly Readonly<Record<string, RatingValue>>[]): number {
  let agree = 0;
  let total = 0;
  for (let i = 0; i < sets.length; i += 1) {
    for (let j = i + 1; j < sets.length; j += 1) {
      const a = sets[i] as Readonly<Record<string, RatingValue>>;
      const b = sets[j] as Readonly<Record<string, RatingValue>>;
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        total += 1;
        if (a[key] !== undefined && String(a[key]) === String(b[key])) agree += 1;
      }
    }
  }
  return total === 0 ? 10000 : Math.round((agree / total) * 10000);
}

const sameValues = (a: Readonly<Record<string, RatingValue>>, b: Readonly<Record<string, RatingValue>>): boolean => canonicalJson(a) === canonicalJson(b);

/**
 * Consensus (16 §4.5 step 1–2): every primary unit identical across ≥ `minAdjudicators` Referee adjudicators of the
 * round → consensus; otherwise a Standards Author decides. For a client set, when all our adjudicators agree with
 * each other and disagree with the lab's value, the item is disputed (never scored against it).
 */
export function adjudicationOutcome(adjudications: readonly Adjudication[], round: 'initial' | 're_adjudication', minAdjudicators: number): AdjudicationOutcome {
  const ours = adjudications.filter((a) => a.round === round && a.role === 'referee');
  const author = adjudications.filter((a) => a.round === round && a.role === 'standards_author').at(-1);
  const lab = adjudications.find((a) => a.role === 'lab_reference');
  const agreementBps = pairwiseAgreementBps(ours.map((a) => a.values));
  if (ours.length < minAdjudicators) {
    if (author && ours.length > 0) return { kind: 'resolved_by_standards_author', values: { ...author.values }, agreementBps };
    return { kind: 'pending', have: ours.length, need: minAdjudicators };
  }
  const first = ours[0] as Adjudication;
  const unanimous = ours.every((a) => sameValues(a.values, first.values));
  if (unanimous) {
    if (lab && !sameValues(lab.values, first.values)) return { kind: 'lab_reference_disputed', values: { ...first.values }, agreementBps };
    return { kind: 'consensus', values: { ...first.values }, agreementBps };
  }
  if (author) return { kind: 'resolved_by_standards_author', values: { ...author.values }, agreementBps };
  return { kind: 'needs_standards_author', agreementBps };
}

export interface DisputeInput {
  /** Independent first-revision ratings of distinct raters on the item's primary unit(s), stringified. */
  readonly ratings: readonly string[];
  readonly reference: string;
}

export interface DisputeRule {
  readonly minRaters: number;
  readonly maxUpperBps: number;
  readonly modalShareBps: number;
}

/**
 * Rule GD-1 (16 §4.5 step 3): n ≥ min raters; flag if the Wilson 95% upper bound of matches/n is below
 * max_upper and the most common non-reference value holds ≥ modal_share of the non-matching ratings. The rule flags;
 * humans re-adjudicate.
 */
export function goldDisputeFires(input: DisputeInput, rule: DisputeRule): { fires: boolean; n: number; matches: number; upper: number | null; modalShare: number | null } {
  const n = input.ratings.length;
  const matches = input.ratings.filter((r) => r === input.reference).length;
  if (n < rule.minRaters) return { fires: false, n, matches, upper: null, modalShare: null };
  const interval = wilson(matches, n);
  const upper = interval?.high ?? null;
  const misses = input.ratings.filter((r) => r !== input.reference);
  const counts = new Map<string, number>();
  for (const m of misses) counts.set(m, (counts.get(m) ?? 0) + 1);
  const modal = Math.max(0, ...counts.values());
  const modalShare = misses.length === 0 ? 0 : modal / misses.length;
  const fires = upper !== null && upper < rule.maxUpperBps / 10000 && modalShare >= rule.modalShareBps / 10000;
  return { fires, n, matches, upper, modalShare };
}

/** content_sha256 of a version: canonical JSON of (item_id, reference_values) sorted by item_id (16 §2.2). */
export function goldVersionContentSha256(items: readonly { readonly itemId: string; readonly referenceValues: Readonly<Record<string, RatingValue>> }[]): string {
  const rows = [...items].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)).map((i) => ({ item_id: i.itemId, reference_values: i.referenceValues }));
  return sha256Hex(canonicalJson(rows));
}

/** Over-exposure (16 §4.5 step 6): served at least the policy's max exposures → retirement candidate. */
export function overExposed(exposureCount: number, maxExposures: number): boolean {
  return exposureCount >= maxExposures;
}
