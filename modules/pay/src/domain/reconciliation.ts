/**
 * Reconciliation rules (17 §4.12, §3.14; PAY-I2–PAY-I4, PAY-I25). Pure matching of provider report lines to payout
 * attempts and comparison of projections with their folds; the commands store matches and exceptions by dedupe key.
 */
import type { ReconExceptionType } from './types';
import { BLOCKING_RECON_EXCEPTIONS } from './types';

export interface ReportLine {
  readonly id: string;
  readonly externalId: string;
  readonly entryType: 'transfer' | 'transfer_reversal' | 'payout' | 'payout_failure' | 'outbound_payment' | 'outbound_return' | 'fee' | 'topup' | 'fx_conversion' | 'adjustment' | 'other';
  readonly direction: 'debit' | 'credit';
  readonly amountMinor: bigint;
  readonly feeMinor: bigint;
  readonly currency: string;
  readonly providerObjectRef: string | null;
  readonly ourReference: string | null;
  readonly occurredAt: string;
}

export interface AttemptView {
  readonly id: string;
  readonly typedId: string;
  readonly providerTransferRef: string | null;
  readonly providerPayoutRef: string | null;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly status: string;
  readonly inTransitAt: string | null;
  readonly payRunItemId: string;
}

export type MatchOutcome =
  | { readonly kind: 'match'; readonly attemptId: string; readonly method: 'provider_ref' | 'our_reference'; readonly mismatch: ReconExceptionType | null }
  | { readonly kind: 'fuzzy'; readonly attemptId: string }
  | { readonly kind: 'fee' }
  | { readonly kind: 'topup' }
  | { readonly kind: 'unmatched' };

const PAYOUT_ENTRY_TYPES = new Set(['transfer', 'payout', 'outbound_payment']);

/** The decision flow of 17 §4.12: provider ref, then our reference, then fee/top-up, then a unique same-day amount. */
export function matchReportLine(line: ReportLine, attempts: readonly AttemptView[]): MatchOutcome {
  if (line.entryType === 'fee') return { kind: 'fee' };
  if (line.entryType === 'topup') return { kind: 'topup' };
  const byRef = line.providerObjectRef === null ? undefined : attempts.find((a) => a.providerTransferRef === line.providerObjectRef || a.providerPayoutRef === line.providerObjectRef);
  if (byRef) return { kind: 'match', attemptId: byRef.id, method: 'provider_ref', mismatch: compare(line, byRef) };
  const byOurs = line.ourReference === null ? undefined : attempts.find((a) => a.typedId === line.ourReference || a.id === line.ourReference);
  if (byOurs) return { kind: 'match', attemptId: byOurs.id, method: 'our_reference', mismatch: compare(line, byOurs) };
  if (PAYOUT_ENTRY_TYPES.has(line.entryType)) {
    const day = line.occurredAt.slice(0, 10);
    const same = attempts.filter((a) => a.amountMinor === line.amountMinor && a.currency === line.currency && (a.inTransitAt ?? '').slice(0, 10) === day);
    if (same.length === 1 && same[0]) return { kind: 'fuzzy', attemptId: same[0].id };
  }
  return { kind: 'unmatched' };
}

function compare(line: ReportLine, a: AttemptView): ReconExceptionType | null {
  if (line.currency !== a.currency) return 'currency_mismatch';
  if (PAYOUT_ENTRY_TYPES.has(line.entryType) && line.amountMinor !== a.amountMinor) return 'amount_mismatch';
  if ((line.entryType === 'transfer_reversal' || line.entryType === 'payout_failure' || line.entryType === 'outbound_return') && a.status === 'paid') {
    return 'status_mismatch';
  }
  return null;
}

/** Two provider transfers for one run item (17 §4.12): blocking, runbook. */
export function duplicatePayouts(matches: readonly { attemptId: string; providerObjectRef: string | null }[], attempts: readonly AttemptView[]): string[] {
  const refsByItem = new Map<string, Set<string>>();
  for (const m of matches) {
    const a = attempts.find((x) => x.id === m.attemptId);
    if (!a || m.providerObjectRef === null) continue;
    const s = refsByItem.get(a.payRunItemId) ?? new Set<string>();
    s.add(m.providerObjectRef);
    refsByItem.set(a.payRunItemId, s);
  }
  return [...refsByItem.entries()].filter(([, s]) => s.size > 1).map(([item]) => item).sort();
}

export function severityOf(type: ReconExceptionType): 'blocking' | 'warning' {
  return BLOCKING_RECON_EXCEPTIONS.has(type) ? 'blocking' : 'warning';
}

export function dedupeKey(type: ReconExceptionType, object: string): string {
  return `${type}:${object}`;
}

/** PAY-I4: per practitioner and currency, liability balances equal line sums by status (credit lines only). */
export function subledgerDiffs(
  balances: readonly { practitionerId: string; currency: string; code: string; balanceMinor: bigint }[],
  lineSums: readonly { practitionerId: string; currency: string; code: string; sumMinor: bigint }[],
): { practitionerId: string; currency: string; code: string; expectedMinor: bigint; actualMinor: bigint }[] {
  const key = (p: string, c: string, k: string) => `${p}|${c}|${k}`;
  const expected = new Map<string, bigint>();
  for (const s of lineSums) expected.set(key(s.practitionerId, s.currency, s.code), s.sumMinor);
  const actual = new Map<string, bigint>();
  for (const b of balances) actual.set(key(b.practitionerId, b.currency, b.code), b.balanceMinor);
  const keys = new Set([...expected.keys(), ...actual.keys()]);
  const out: { practitionerId: string; currency: string; code: string; expectedMinor: bigint; actualMinor: bigint }[] = [];
  for (const k of [...keys].sort()) {
    const e = expected.get(k) ?? 0n;
    const a = actual.get(k) ?? 0n;
    if (e !== a) {
      const [practitionerId = '', currency = '', code = ''] = k.split('|');
      out.push({ practitionerId, currency, code, expectedMinor: e, actualMinor: a });
    }
  }
  return out;
}

/** Provider balance check (17 §4.12): available + pending vs our 1020 at the same instant, within tolerance. */
export function balanceMismatch(availableMinor: bigint, pendingMinor: bigint, ledgerMinor: bigint, toleranceMinor: bigint): boolean {
  const diff = availableMinor + pendingMinor - ledgerMinor;
  return (diff < 0n ? -diff : diff) > toleranceMinor;
}
