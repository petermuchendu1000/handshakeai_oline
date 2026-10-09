/**
 * The pay line state machine (17 §3.1), mirrored exactly by `pay.pay_line_events_transition_check` in the database:
 * the domain decides whether a move is allowed, the trigger refuses anything else (PAY-I5).
 */
import type { LineEventType, LineStatus, LineType } from './types';

/** Target status of an event from a status (null = not allowed). `from = null` is a new line. */
export function nextStatus(from: LineStatus | null, event: LineEventType, isAccepted: boolean): LineStatus | null {
  if (from === null) return event === 'submitted' || event === 'accepted' ? event : null;
  switch (event) {
    case 'accepted':
      if (from === 'submitted') return 'accepted';
      if (from === 'held') return 'held';
      return null;
    case 'held':
      return from === 'submitted' || from === 'accepted' || from === 'released' || from === 'carried_forward' ? 'held' : null;
    case 'released':
      return from === 'held' ? (isAccepted ? 'released' : 'submitted') : null;
    case 'forfeited':
      return from === 'held' ? 'forfeited' : null;
    case 'included':
      return from === 'accepted' || from === 'released' || from === 'carried_forward' ? 'included' : null;
    case 'paid':
      return from === 'included' ? 'paid' : null;
    case 'carried_forward':
      return from === 'included' || from === 'paid' ? 'carried_forward' : null;
    case 'superseded':
      return from === 'submitted' || from === 'accepted' || from === 'released' || from === 'carried_forward' ? 'superseded' : null;
    case 'submitted':
      return null;
  }
}

export const TERMINAL_STATUSES: ReadonlySet<LineStatus> = new Set<LineStatus>(['paid', 'forfeited', 'superseded']);

/** Accepted pay never goes back (X3): only these statuses count as "will be paid". */
export function isPayable(status: LineStatus): boolean {
  return status === 'accepted' || status === 'released' || status === 'carried_forward';
}

export type GuardSDecision =
  | { readonly allowed: true; readonly kind: 'increase' | 'own_decrease' | 'fraud_decrease' | 'equal' }
  | { readonly allowed: false; readonly reason: 'status' | 'decrease_needs_fraud_finding' };

/**
 * Guard S (17 §3.1): a line may be superseded only when it is not held, included or paid; and either the replacement
 * is not lower, or the decrease is the practitioner's own time correction, or a fraud-finding DR is attached.
 * Otherwise an increase becomes an `adjustment_credit` and a decrease is refused
 * (`PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`).
 */
export function guardS(input: {
  readonly status: LineStatus;
  readonly originalMinor: bigint;
  readonly replacementMinor: bigint;
  readonly practitionerOwnCorrection: boolean;
  readonly fraudFindingWithDr: boolean;
}): GuardSDecision {
  if (!(input.status === 'submitted' || input.status === 'accepted' || input.status === 'released' || input.status === 'carried_forward')) {
    return { allowed: false, reason: 'status' };
  }
  if (input.replacementMinor > input.originalMinor) return { allowed: true, kind: 'increase' };
  if (input.replacementMinor === input.originalMinor) return { allowed: true, kind: 'equal' };
  if (input.practitionerOwnCorrection) return { allowed: true, kind: 'own_decrease' };
  if (input.fraudFindingWithDr) return { allowed: true, kind: 'fraud_decrease' };
  return { allowed: false, reason: 'decrease_needs_fraud_finding' };
}

/**
 * How a time correction reaches pay (17 §4.11): supersede while the line is open, queue it while held, defer while
 * included, and after payment an increase is an adjustment credit and a decrease is recorded as not applied (no
 * clawback, C5).
 */
export type CorrectionRoute = 'supersede' | 'queue_until_hold_resolves' | 'defer_until_payout' | 'adjustment_credit' | 'not_applied' | 'refuse';

export function correctionRoute(status: LineStatus, increase: boolean, practitionerOwn: boolean): CorrectionRoute {
  switch (status) {
    case 'submitted':
    case 'accepted':
    case 'released':
    case 'carried_forward':
      return increase || practitionerOwn ? 'supersede' : 'refuse';
    case 'held':
      return 'queue_until_hold_resolves';
    case 'included':
      return 'defer_until_payout';
    case 'paid':
      return increase ? 'adjustment_credit' : 'not_applied';
    case 'forfeited':
    case 'superseded':
      return 'not_applied';
  }
}

/** Direction by type (00 §7.1 "signs by type"). */
export function directionOf(lineType: LineType): 'credit' | 'debit' {
  return lineType === 'adjustment_debit' ? 'debit' : 'credit';
}
