/**
 * Statement content (17 §2.2.6, §4.4; E-30; C5 statement before money, C6 re-derivation). Pure: the approval command
 * passes the practitioner's included, held, released and pending lines and gets the header totals and the ordered
 * statement lines that `pay.publish_statement` hashes.
 */
import type { LineType } from './types';
import { CREDIT_LINE_TYPES } from './types';

export interface StatementSourceLine {
  readonly payLineId: string;
  readonly lineType: LineType;
  readonly direction: 'credit' | 'debit';
  readonly amountMinor: bigint;
  readonly workDateOn: string;
  readonly engagementId: string | null;
  readonly rateSource: 'placement_locked' | 'rate_card' | 'fixed_amount' | 'formula';
  readonly rateMinor: bigint | null;
  readonly rateUnit: string | null;
  readonly loggedSeconds: number | null;
  readonly paidSeconds: number | null;
  readonly capSeconds: number | null;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly explanationCode: string | null;
  /** In this run (paid in this statement). */
  readonly inRun: boolean;
  /** Released from a hold before being included here (counts in credits, links to the holding statement). */
  readonly wasReleased: boolean;
  readonly relatedStatementId: string | null;
  /** Status when not in the run: held lines are shown, pending lines are for information. */
  readonly statusOutsideRun: 'held' | 'pending' | null;
}

export interface StatementLineRow {
  readonly line_no: number;
  readonly pay_line_id: string;
  readonly presentation_group: string;
  readonly line_type: string;
  readonly status_at_publication: 'paid' | 'held' | 'released' | 'carried_forward' | 'pending';
  readonly amount_minor: string;
  readonly direction: 'credit' | 'debit';
  readonly logged_seconds: number | null;
  readonly paid_seconds: number | null;
  readonly cap_seconds: number | null;
  readonly estimate_min_seconds: number | null;
  readonly estimate_max_seconds: number | null;
  readonly rate_minor: string | null;
  readonly rate_unit: 'hour' | 'item' | 'fixed' | null;
  readonly explanation_code: string | null;
  readonly related_statement_id: string | null;
}

export interface StatementTotals {
  readonly grossMinor: bigint;
  readonly creditsMinor: bigint;
  readonly heldMinor: bigint;
  readonly debitsMinor: bigint;
  readonly netMinor: bigint;
}

export const QUALIFICATION_GROUP = 'qualification_and_training';

/** The E-30 group a line sits in: its engagement, or "Qualification and training". */
export function presentationGroup(l: Pick<StatementSourceLine, 'engagementId' | 'lineType'>): string {
  if (l.engagementId) return l.engagementId;
  return QUALIFICATION_GROUP;
}

/** statement_lines.rate_unit is hour, item or fixed (database check): per-unit rates show as `item`. */
export function statementRateUnit(l: Pick<StatementSourceLine, 'rateSource' | 'rateUnit' | 'rateMinor'>): 'hour' | 'item' | 'fixed' | null {
  if (l.rateSource === 'fixed_amount' || l.rateSource === 'formula') return l.rateMinor === null ? null : 'fixed';
  if (l.rateUnit === null) return null;
  return l.rateUnit === 'hour' ? 'hour' : 'item';
}

/** Totals per the statement check (net = gross + credits − debits; held shown, never deducted). */
export function statementTotals(lines: readonly StatementSourceLine[]): StatementTotals {
  let gross = 0n;
  let credits = 0n;
  let held = 0n;
  let debits = 0n;
  for (const l of lines) {
    if (l.inRun) {
      if (l.direction === 'debit') debits += l.amountMinor;
      else if (l.wasReleased || CREDIT_LINE_TYPES.has(l.lineType)) credits += l.amountMinor;
      else gross += l.amountMinor;
    } else if (l.statusOutsideRun === 'held') {
      held += l.amountMinor;
    }
  }
  return { grossMinor: gross, creditsMinor: credits, heldMinor: held, debitsMinor: debits, netMinor: gross + credits - debits };
}

/** Ordered statement lines: group, then work date, then line id (stable, so the hash re-derives). */
export function statementLines(lines: readonly StatementSourceLine[]): StatementLineRow[] {
  const sorted = [...lines].sort((a, b) => {
    const ga = presentationGroup(a);
    const gb = presentationGroup(b);
    if (ga !== gb) return ga === QUALIFICATION_GROUP ? 1 : gb === QUALIFICATION_GROUP ? -1 : ga < gb ? -1 : 1;
    if (a.workDateOn !== b.workDateOn) return a.workDateOn < b.workDateOn ? -1 : 1;
    return a.payLineId < b.payLineId ? -1 : 1;
  });
  return sorted.map((l, i) => ({
    line_no: i + 1,
    pay_line_id: l.payLineId,
    presentation_group: presentationGroup(l),
    line_type: l.lineType,
    status_at_publication: l.inRun ? (l.wasReleased ? 'released' : 'paid') : (l.statusOutsideRun ?? 'pending'),
    amount_minor: l.amountMinor.toString(),
    direction: l.direction,
    logged_seconds: l.loggedSeconds,
    paid_seconds: l.paidSeconds,
    cap_seconds: l.capSeconds,
    estimate_min_seconds: l.estimateMinSeconds,
    estimate_max_seconds: l.estimateMaxSeconds,
    rate_minor: l.rateMinor === null ? null : l.rateMinor.toString(),
    rate_unit: statementRateUnit(l),
    explanation_code: l.explanationCode,
    related_statement_id: l.relatedStatementId,
  }));
}

/** Statement pill derived from the run item and attempts (17 §3 intro): never stored. */
export function statementStatus(input: { itemStatus: string | null; runStatus: string; wasLate: boolean }): 'scheduled' | 'processing' | 'paid' | 'late_credited' | 'returned' {
  if (input.itemStatus === 'returned') return 'returned';
  if (input.itemStatus === 'paid') return input.wasLate ? 'late_credited' : 'paid';
  if (input.itemStatus === 'sending' || input.itemStatus === 'in_transit') return 'processing';
  return 'scheduled';
}

/** E-30 "Rules applied" bullets generated from the rules that fired (keys into the pay catalogue). */
export function rulesApplied(lines: readonly Pick<StatementSourceLine, 'lineType' | 'explanationCode'>[]): string[] {
  const keys = new Set<string>();
  for (const l of lines) {
    if (l.explanationCode === 'paid_actual_to_cap' || l.explanationCode === 'paid_to_cap' || l.explanationCode === 'paid_actual_time') keys.add('actual_time');
    if (l.explanationCode === 'paid_to_cap') keys.add('cap');
    if (l.lineType === 'wind_down') keys.add('wind_down');
    if (l.lineType === 'late_credit') keys.add('late_credit');
    if (l.lineType === 'protected_premium') keys.add('protected_premium');
    if (l.lineType === 'adjustment_credit' || l.lineType === 'adjustment_debit') keys.add('adjustment');
  }
  return [...keys].sort();
}
