/**
 * Holds and pay queries (17 §3.3, §3.4, §4.8, §4.9; C5, X4; 35 R-095, R-097, R-106). Pure guards; the database
 * repeats the hard ones (two people, basis open, forfeiture conditions).
 */
import type { DisputeStatus, HoldBasisType } from './types';

/** Separation of duties (17 §6.1): the approver is a different human, not the subject practitioner. */
export function twoPersonOk(input: { actorUserId: string | null; otherUserId: string | null; actorIsSubject: boolean }): boolean {
  return input.actorUserId !== null && input.otherUserId !== null && input.actorUserId !== input.otherUserId && !input.actorIsSubject;
}

export type HoldResolution = 'released_in_full' | 'partly_forfeited' | 'forfeited_in_full';

/** Resolution once no line of the hold is still held (17 §2.2.4). Null while lines remain held. */
export function holdResolution(lineStatuses: readonly { status: string; forfeited: boolean }[]): HoldResolution | null {
  if (lineStatuses.some((l) => l.status === 'held')) return null;
  const forfeited = lineStatuses.filter((l) => l.forfeited).length;
  if (forfeited === 0) return 'released_in_full';
  return forfeited === lineStatuses.length ? 'forfeited_in_full' : 'partly_forfeited';
}

export interface ForfeitConditions {
  readonly fraudFindingCoversLines: boolean;
  readonly fraudFindingReversed: boolean;
  readonly upheldAppealCoversLines: boolean;
  readonly secondApproverDistinct: boolean;
}

/** PAY-I27: fraud finding, upheld appeal decision covering the lines and two people, together (R-097). */
export function forfeitBlocker(c: ForfeitConditions): 'fraud_finding' | 'appeal_pending' | 'second_approver' | null {
  if (!c.fraudFindingCoversLines || c.fraudFindingReversed) return 'fraud_finding';
  if (!c.upheldAppealCoversLines) return 'appeal_pending';
  if (!c.secondApproverDistinct) return 'second_approver';
  return null;
}

/** Auto-release triggers of `pay.enforce_hold_limits` (17 §7; X4, R-095, R-106). */
export function autoReleaseReason(h: {
  status: string;
  basisType: HoldBasisType;
  basisClosedWithoutFinding: boolean;
  activatedAt: string | null;
  linkedToAccountReview: boolean;
  slaBreached: boolean;
  renewedOnce: boolean;
  now: string;
  maxUnnotifiedHours: number | null;
}): 'basis_closed' | 'unnotified' | 'review_sla_breached' | null {
  if (h.status !== 'active') return null;
  if (h.basisClosedWithoutFinding) return 'basis_closed';
  if (h.basisType === 'ts_case' && !h.linkedToAccountReview && h.activatedAt !== null && h.maxUnnotifiedHours !== null
      && Date.parse(h.now) - Date.parse(h.activatedAt) >= h.maxUnnotifiedHours * 3_600_000) return 'unnotified';
  if (h.slaBreached && !h.renewedOnce) return 'review_sla_breached';
  return null;
}

/** Allowed pay query transitions (17 §3.4), mirrored by pay.pay_disputes_guard. */
const DISPUTE_MOVES: ReadonlySet<string> = new Set([
  'received>with_finance', 'with_finance>needs_input', 'needs_input>with_finance', 'with_finance>resolved', 'resolved>in_second_review',
  'in_second_review>resolved', 'resolved>escalated', 'escalated>resolved', 'received>withdrawn', 'with_finance>withdrawn', 'needs_input>withdrawn',
]);
export function canMoveDispute(from: DisputeStatus, to: DisputeStatus): boolean {
  return DISPUTE_MOVES.has(`${from}>${to}`);
}

export const OPEN_DISPUTE_STATUSES: ReadonlySet<DisputeStatus> = new Set<DisputeStatus>(['received', 'with_finance', 'needs_input', 'in_second_review', 'escalated']);

/** Practitioner-facing status label key of a query (E-32 list): Received / With finance / Needs your input / Resolved, paid / Resolved, no change. */
export function disputeLabelKey(status: DisputeStatus, outcome: string | null): string {
  if (status === 'resolved') return outcome === 'no_change' ? 'resolved_no_change' : 'resolved_paid';
  return status;
}

/** A decision outcome from the amounts (17 §3.4 DecidePayDispute). */
export function outcomeFor(creditMinor: bigint, releasesHold: boolean, expectedMinor: bigint | null): 'paid_in_full' | 'paid_in_part' | 'no_change' {
  if (creditMinor === 0n) return releasesHold ? 'paid_in_full' : 'no_change';
  if (expectedMinor === null || creditMinor >= expectedMinor) return 'paid_in_full';
  return 'paid_in_part';
}
