/**
 * The C5 closure guard, pure (10 §3.11, §4.7; `35` R-114; I-10-01). No clock, no I/O: the caller passes the
 * facts it read from 17 and 14, and this file decides whether a deletion may be scheduled.
 *
 * The rule is "no account is closed while pay is owed or unknown" — **fail closed** (AP11). A query that
 * errored or timed out produces a `pay_unknown` blocker, which blocks exactly as a known amount does, and the
 * daily re-evaluation tries again. Deletion never forfeits pay.
 */

export type ClosureBlocker =
  | { readonly kind: 'pay_owed'; readonly amount: { readonly amountMinor: string; readonly currency: string }; readonly expectedOn: string | null }
  | { readonly kind: 'pay_held'; readonly amount: { readonly amountMinor: string; readonly currency: string }; readonly accountReviewRef: string | null; readonly reviewBy: string | null }
  | { readonly kind: 'pay_unknown' }
  | { readonly kind: 'active_engagement'; readonly count: number }
  | { readonly kind: 'engagements_unknown' };

/** `ClosureBlockersV1` (10 §2.2 `account_closures.blockers`). */
export const CLOSURE_BLOCKERS_SCHEMA_VERSION = 1;

export interface PayOwedFacts {
  readonly available: boolean;
  /** Everything not yet paid that could become payable: submitted, accepted and held lines (`35` R-114). */
  readonly owed: readonly { readonly owedMinor: string; readonly currency: string }[];
  readonly holds: readonly { readonly amountMinor: string; readonly currency: string; readonly accountReviewRef: string | null; readonly reviewBy: string | null }[];
  readonly nextPayOn: string | null;
}

export interface PlacementFacts {
  readonly available: boolean;
  readonly activeCount: number;
}

const isPositive = (minor: string): boolean => {
  const n = Number(minor);
  return Number.isFinite(n) ? n > 0 : minor.trim() !== '' && minor.trim() !== '0';
};

/**
 * The blockers for one closure. Order is the order E-51 lists them in: money first, because that is the
 * commitment (C5), then engagements, which the person can end themselves.
 */
export function closureBlockers(pay: PayOwedFacts, placements: PlacementFacts): ClosureBlocker[] {
  const blockers: ClosureBlocker[] = [];
  if (!pay.available) {
    // AP11: we could not confirm pay, so we do not delete. E-51 says so honestly and we check again daily.
    blockers.push({ kind: 'pay_unknown' });
  } else {
    for (const line of pay.owed) {
      if (isPositive(line.owedMinor)) {
        blockers.push({ kind: 'pay_owed', amount: { amountMinor: line.owedMinor, currency: line.currency }, expectedOn: pay.nextPayOn });
      }
    }
    for (const hold of pay.holds) {
      if (isPositive(hold.amountMinor)) {
        // A held amount is pay owed: the review must be decided before the account can close (`35` R-114).
        blockers.push({
          kind: 'pay_held',
          amount: { amountMinor: hold.amountMinor, currency: hold.currency },
          accountReviewRef: hold.accountReviewRef,
          reviewBy: hold.reviewBy,
        });
      }
    }
  }
  if (!placements.available) {
    blockers.push({ kind: 'engagements_unknown' });
  } else if (placements.activeCount > 0) {
    blockers.push({ kind: 'active_engagement', count: placements.activeCount });
  }
  return blockers;
}

export function closureStatusFor(blockers: readonly ClosureBlocker[]): 'blocked' | 'scheduled' {
  return blockers.length === 0 ? 'scheduled' : 'blocked';
}

/** E-51's typed confirmation. Case- and space-insensitive, because the promise is intent, not spelling drill. */
export const DELETE_CONFIRMATION = 'delete';

export function confirmationMatches(typed: string): boolean {
  return typed.trim().toLowerCase() === DELETE_CONFIRMATION;
}

/** A closure may execute once the cooling-off has ended and it is still `scheduled` (10 §3.11). */
export function mayExecute(status: string, coolingOffEndsAt: string, now: string): boolean {
  return status === 'scheduled' && Date.parse(coolingOffEndsAt) <= Date.parse(now);
}
