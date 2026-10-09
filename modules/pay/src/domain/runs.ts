/**
 * Pay run preparation and payout transitions (17 §3.5–§3.7, §4.3, §4.5, §4.6; PAY-I12–PAY-I16, PAY-I22). Pure: the
 * command reads payable lines, payees, methods and checks; this groups items, names exclusions and exceptions and
 * walks provider statuses through the attempt machine.
 */
import type { AttemptStatus, ExceptionType, ExclusionReason, FailureClass, FailureCode, ItemStatus, LineType, RunStatus } from './types';
import { BLOCKING_EXCEPTIONS } from './types';

export interface PayableLine {
  readonly payLineId: string;
  readonly practitionerId: string;
  readonly currency: string;
  readonly direction: 'credit' | 'debit';
  readonly amountMinor: bigint;
  readonly lineType: LineType;
  /** Cycles since the line's earned cycle closed (for the minimum-payout carry limit). */
  readonly ageCycles: number;
}

export interface MethodView {
  readonly id: string;
  readonly priority: 1 | 2;
  readonly status: 'pending_setup' | 'verifying' | 'ready' | 'needs_attention' | 'disabled' | 'removed';
  readonly eligibleFromAt: string;
  readonly frozen: boolean;
  readonly providerAccountId: string;
  readonly sourceCurrency: string;
}

export interface PayeeView {
  readonly practitionerId: string;
  readonly status: 'active' | 'closure_pending' | 'closed';
  readonly taxReady: boolean;
  readonly methods: readonly MethodView[];
}

export interface ProposedItem {
  readonly practitionerId: string;
  readonly currency: string;
  readonly payoutMethodId: string | null;
  readonly providerAccountId: string | null;
  readonly creditMinor: bigint;
  readonly debitMinor: bigint;
  readonly netMinor: bigint;
  readonly lines: readonly PayableLine[];
  readonly status: 'proposed' | 'excluded';
  readonly exclusionReason: ExclusionReason | null;
}

export interface GroupingRules {
  /** Instant the run sends from: methods must be eligible by then (PAY-I22 is re-checked at send). */
  readonly sendAt: string;
  readonly minimumPayoutMinor: bigint;
  readonly minimumPayoutMaxCarryCycles: number;
}

/** The method an item pays to (17 §4.3 item 2): primary if ready and past its change hold, else backup. */
export function chooseMethod(methods: readonly MethodView[], sendAt: string): { method: MethodView | null; reason: ExclusionReason | null } {
  const usable = methods.filter((m) => m.status === 'ready' && !m.frozen).sort((a, b) => a.priority - b.priority);
  const eligible = usable.find((m) => Date.parse(m.eligibleFromAt) <= Date.parse(sendAt));
  if (eligible) return { method: eligible, reason: null };
  if (usable.length > 0 || methods.some((m) => m.status === 'ready' && m.frozen)) return { method: null, reason: 'method_change_hold' };
  return { method: null, reason: 'no_ready_method' };
}

/**
 * Groups payable lines into items per practitioner × currency (17 §4.3 item 2). Debit lines offset credits; when the
 * offsets would take the net to zero or below, the debits wait for future credits and the credits are paid (C5:
 * never collected by other means). Exclusions keep every line payable.
 */
export function groupItems(lines: readonly PayableLine[], payees: ReadonlyMap<string, PayeeView>, rules: GroupingRules): ProposedItem[] {
  const groups = new Map<string, PayableLine[]>();
  for (const l of lines) {
    const k = `${l.practitionerId}|${l.currency}`;
    const g = groups.get(k);
    if (g) g.push(l);
    else groups.set(k, [l]);
  }
  const items: ProposedItem[] = [];
  for (const [key, group] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [practitionerId = '', currency = ''] = key.split('|');
    const credits = group.filter((l) => l.direction === 'credit');
    let debits = group.filter((l) => l.direction === 'debit');
    const creditMinor = credits.reduce((s, l) => s + l.amountMinor, 0n);
    let debitMinor = debits.reduce((s, l) => s + l.amountMinor, 0n);
    if (debitMinor >= creditMinor) {
      debits = [];
      debitMinor = 0n;
    }
    if (creditMinor === 0n) continue;
    const net = creditMinor - debitMinor;
    const payee = payees.get(practitionerId);
    let reason: ExclusionReason | null = null;
    let method: MethodView | null = null;
    if (!payee || payee.status === 'closed') reason = 'payee_closed';
    else {
      const chosen = chooseMethod(payee.methods, rules.sendAt);
      method = chosen.method;
      reason = chosen.reason;
      if (reason === null && !payee.taxReady) reason = 'tax_profile_missing';
      const oldest = Math.max(...group.map((l) => l.ageCycles));
      if (reason === null && payee.status !== 'closure_pending' && net < rules.minimumPayoutMinor && oldest < rules.minimumPayoutMaxCarryCycles) {
        reason = 'below_minimum';
      }
    }
    items.push({
      practitionerId,
      currency,
      payoutMethodId: reason === null ? (method?.id ?? null) : null,
      providerAccountId: reason === null ? (method?.providerAccountId ?? null) : null,
      creditMinor,
      debitMinor,
      netMinor: net,
      lines: [...credits, ...debits],
      status: reason === null ? 'proposed' : 'excluded',
      exclusionReason: reason,
    });
  }
  return items;
}

/** Warning exception per exclusion reason (A-17 §4); null when the exclusion raises none. */
export function exceptionForExclusion(reason: ExclusionReason): ExceptionType | null {
  switch (reason) {
    case 'no_ready_method':
    case 'method_change_hold':
      return 'method_not_ready';
    case 'tax_profile_missing':
      return 'tax_profile_missing';
    case 'below_minimum':
      return 'below_minimum';
    default:
      return null;
  }
}

export function isBlocking(type: ExceptionType): boolean {
  return BLOCKING_EXCEPTIONS.has(type);
}

/** A-17 amount rule: item net above `multiple_bps` × the practitioner's trailing median. */
export function overMedianMultiple(netMinor: bigint, trailingMedianMinor: bigint | null, multipleBps: number): boolean {
  if (trailingMedianMinor === null || trailingMedianMinor === 0n) return false;
  return netMinor * 10000n > trailingMedianMinor * BigInt(multipleBps);
}

export interface FundingNeed {
  readonly providerAccountId: string;
  readonly currency: string;
  readonly requiredMinor: bigint;
  readonly availableMinor: bigint | null;
  readonly covered: boolean | null;
}

/** Funding per provider account (17 §4.3 item 3): required vs available; unknown availability is not covered. */
export function fundingNeeds(items: readonly ProposedItem[], available: ReadonlyMap<string, bigint>): FundingNeed[] {
  const need = new Map<string, { currency: string; required: bigint }>();
  for (const i of items) {
    if (i.status !== 'proposed' || i.providerAccountId === null) continue;
    const n = need.get(i.providerAccountId) ?? { currency: i.currency, required: 0n };
    n.required += i.netMinor;
    need.set(i.providerAccountId, n);
  }
  return [...need.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([providerAccountId, n]) => {
    const a = available.get(providerAccountId);
    return { providerAccountId, currency: n.currency, requiredMinor: n.required, availableMinor: a ?? null, covered: a === undefined ? null : a >= n.required };
  });
}

/** Allowed run transitions (17 §3.5), mirrored by pay.pay_runs_guard. */
const RUN_MOVES: ReadonlySet<string> = new Set([
  'draft>ready', 'ready>draft', 'ready>approved', 'approved>sending', 'sending>sent', 'sending>partially_failed', 'draft>late', 'ready>late',
  'approved>late', 'sending>late', 'late>ready', 'late>approved', 'late>sending', 'sent>settled', 'partially_failed>settled',
]);
export function canMoveRun(from: RunStatus, to: RunStatus): boolean {
  return RUN_MOVES.has(`${from}>${to}`);
}

const ITEM_MOVES: ReadonlySet<string> = new Set([
  'proposed>excluded', 'excluded>proposed', 'proposed>included', 'included>sending', 'sending>in_transit', 'sending>failed', 'in_transit>paid',
  'in_transit>failed', 'paid>returned',
]);
export function canMoveItem(from: ItemStatus, to: ItemStatus): boolean {
  return ITEM_MOVES.has(`${from}>${to}`);
}

const ATTEMPT_MOVES: ReadonlySet<string> = new Set([
  'created>submitting', 'created>cancelled', 'submitting>submitted', 'submitting>unknown', 'submitting>failed', 'unknown>submitted', 'unknown>failed',
  'submitted>in_transit', 'submitted>failed', 'in_transit>paid', 'in_transit>failed', 'paid>returned',
]);
export function canMoveAttempt(from: AttemptStatus, to: AttemptStatus): boolean {
  return ATTEMPT_MOVES.has(`${from}>${to}`);
}

/**
 * The ordered path from the attempt's status to a provider-reported status (17 §4.5 item 6: out-of-order events are
 * applied in order, `submitted` → `in_transit` → `paid`, each posted once). Null when no path exists.
 */
export function attemptPath(from: AttemptStatus, to: AttemptStatus): AttemptStatus[] | null {
  if (from === to) return [];
  const forward: AttemptStatus[] = ['created', 'submitting', 'submitted', 'in_transit', 'paid', 'returned'];
  if (to === 'failed') {
    if (from === 'created' || from === 'submitting' || from === 'unknown' || from === 'submitted' || from === 'in_transit') {
      return from === 'created' ? ['submitting', 'failed'] : ['failed'];
    }
    return null;
  }
  if (from === 'unknown') {
    const rest = attemptPath('submitted', to);
    return rest === null ? null : ['submitted', ...rest];
  }
  const a = forward.indexOf(from);
  const b = forward.indexOf(to);
  if (a < 0 || b < 0 || b <= a) return null;
  if (to === 'returned' && from !== 'paid') {
    const toPaid = attemptPath(from, 'paid');
    return toPaid === null ? null : [...toPaid, 'returned'];
  }
  return forward.slice(a + 1, b + 1);
}

/** Failure class of a normalised failure code (17 §4.6). */
export function failureClassOf(code: FailureCode): FailureClass {
  switch (code) {
    case 'provider_outage':
    case 'rate_limited':
    case 'insufficient_platform_balance':
      return 'retryable';
    case 'account_closed':
    case 'invalid_account':
    case 'payee_restricted':
      return 'practitioner_action';
    default:
      return 'definitive';
  }
}

/** Late cause from a failure (17 §3.12): our cause unless the practitioner's details were wrong. */
export function lateCauseOf(code: FailureCode | null): 'our_processing' | 'funding_shortfall' | 'provider_outage' | 'practitioner_details' {
  switch (code) {
    case 'insufficient_platform_balance':
      return 'funding_shortfall';
    case 'provider_outage':
    case 'rate_limited':
      return 'provider_outage';
    case 'invalid_account':
    case 'account_closed':
      return 'practitioner_details';
    default:
      return 'our_processing';
  }
}

/** Run status after all items are final or sent (17 §3.5): any definitive failure → partially_failed. */
export function runStatusAfterSend(itemStatuses: readonly ItemStatus[]): 'sending' | 'sent' | 'partially_failed' {
  const live = itemStatuses.filter((s) => s !== 'excluded' && s !== 'proposed');
  if (live.some((s) => s === 'sending' || s === 'included')) return 'sending';
  return live.some((s) => s === 'failed') ? 'partially_failed' : 'sent';
}

/** Idempotency key of an attempt: `pyt_<typed id body>` (17 §2.2.5), sent as Stripe Idempotency-Key. */
export function attemptIdempotencyKey(attemptTypedId: string): string {
  return attemptTypedId.startsWith('pyt_') ? attemptTypedId : `pyt_${attemptTypedId}`;
}
