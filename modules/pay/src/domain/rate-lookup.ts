/**
 * Rate card precedence (17 §2.2.1 rate_cards; `domain/rateLookup.ts` in the document). The SQL function
 * `pay.get_rate_card` is the production resolution path (35 R-100); this pure copy of its ordering drives unit and
 * property tests and the A-20 impact simulation, so both stay identical:
 *   1. a card for the field beats the all-fields card,
 *   2. then a card for the level beats the all-levels card,
 *   3. then the exact pay location group beats `global`,
 *   4. then rate unit, then id, for determinism.
 */
import type { Level, PaySubject, RateUnit } from './types';

export interface RateCardRow {
  readonly id: string;
  readonly paySubject: PaySubject;
  readonly fieldId: string | null;
  readonly level: Level | null;
  readonly payLocationGroup: string;
  readonly rateUnit: RateUnit;
  readonly rateMinor: bigint;
  readonly currency: string;
}

export interface RateQuery {
  readonly paySubject: PaySubject;
  readonly fieldId: string | null;
  readonly level: Level | null;
  readonly payLocationGroup: string | null;
  readonly rateUnit?: RateUnit | null;
}

export function matches(card: RateCardRow, q: RateQuery): boolean {
  const group = q.payLocationGroup ?? 'global';
  return (
    card.paySubject === q.paySubject &&
    (card.fieldId === null || card.fieldId === q.fieldId) &&
    (card.level === null || card.level === q.level) &&
    (card.payLocationGroup === group || card.payLocationGroup === 'global') &&
    (q.rateUnit === undefined || q.rateUnit === null || card.rateUnit === q.rateUnit)
  );
}

function rank(card: RateCardRow, q: RateQuery): [number, number, number] {
  const group = q.payLocationGroup ?? 'global';
  return [card.fieldId !== null ? 0 : 1, card.level !== null ? 0 : 1, card.payLocationGroup === group ? 0 : 1];
}

export function pickRateCard<T extends RateCardRow>(cards: readonly T[], q: RateQuery): T | null {
  const candidates = cards.filter((c) => matches(c, q));
  candidates.sort((a, b) => {
    const ra = rank(a, q);
    const rb = rank(b, q);
    for (let i = 0; i < 3; i += 1) if (ra[i] !== rb[i]) return (ra[i] ?? 0) - (rb[i] ?? 0);
    if (a.rateUnit !== b.rateUnit) return a.rateUnit < b.rateUnit ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return candidates[0] ?? null;
}

export interface MethodLintIssue {
  readonly code: 'non_positive_rate' | 'up_to_wording' | 'duplicate_dimensions' | 'cap_missing' | 'currency_mixed';
  readonly cardId?: string;
}

/**
 * `SubmitRateMethodForApproval` lint (17 §3.10): every card positive, no "up to" wording in the method text, no two
 * cards on the same dimensions, a cap on per-unit cards under a fixed cap, one contract currency.
 */
export function lintMethod(input: {
  readonly overrunCapKind: 'multiple_of_estimate_max' | 'fixed_per_subject';
  readonly bodyText: string;
  readonly cards: readonly (RateCardRow & { capSeconds: number | null })[];
}): MethodLintIssue[] {
  const issues: MethodLintIssue[] = [];
  if (/\bup\s+to\b/i.test(input.bodyText)) issues.push({ code: 'up_to_wording' });
  const seen = new Set<string>();
  const currencies = new Set<string>();
  for (const c of input.cards) {
    if (c.rateMinor <= 0n) issues.push({ code: 'non_positive_rate', cardId: c.id });
    const key = [c.paySubject, c.fieldId ?? '', c.level ?? '', c.payLocationGroup, c.rateUnit].join('|');
    if (seen.has(key)) issues.push({ code: 'duplicate_dimensions', cardId: c.id });
    seen.add(key);
    currencies.add(c.currency);
    if (input.overrunCapKind === 'fixed_per_subject' && c.rateUnit !== 'hour' && c.capSeconds === null) issues.push({ code: 'cap_missing', cardId: c.id });
  }
  if (currencies.size > 1) issues.push({ code: 'currency_mixed' });
  return issues;
}

/**
 * C3 impact simulation (17 §3.10, §4.14): a new version must not price any existing placement below its locked rate.
 * Returns the placements whose card in the new version would be lower than their lock.
 */
export function placementsLoweredBy<T extends RateCardRow>(
  newCards: readonly T[],
  placements: readonly { placementId: string; query: RateQuery; lockedRateMinor: bigint }[],
): string[] {
  const lowered: string[] = [];
  for (const p of placements) {
    const card = pickRateCard(newCards, p.query);
    if (card !== null && card.rateMinor < p.lockedRateMinor) lowered.push(p.placementId);
  }
  return lowered;
}
