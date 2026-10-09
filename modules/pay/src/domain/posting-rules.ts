/**
 * Posting rules (17 §2.2.7, `domain/postingRules.ts` in the document): which accounts a line event or a cash
 * movement debits and credits. The domain decides whether a transition is allowed (line-machine.ts), this decides
 * the accounts, and `pay.post_journal_entry` decides whether the entry is valid (§4.2 item 1).
 *
 * [decided in build] two refinements the table leaves open, both forced by the database's own checks:
 *  - an `adjustment_debit` line's first `accepted` event must carry a journal entry (ck_pay_line_events__journal_entry),
 *    while 17 says the offset moves no money until inclusion; it posts a balanced memo entry on 5095 (net zero).
 *  - a debit (fraud offset) line inside a paid, failed or returned item moves with the item: `paid` Dr 1030 Cr 2040,
 *    `carried_forward` from `included` Dr 5900 Cr 2040, from `paid` Dr 5900 Cr 1020; debit lines are posted before
 *    credit lines whenever money leaves 2040 (and after them when it arrives), so no non-negative account dips.
 */
import type { LineStatus, LineType } from './types';

export interface AccountRef {
  readonly code: string;
  readonly practitionerId?: string;
  readonly providerAccountId?: string;
  readonly contractingEntityId?: string;
}

export type EntryType =
  | 'accrual' | 'acceptance' | 'hold' | 'release' | 'inclusion' | 'payout_sent' | 'payout_settled' | 'payout_failed'
  | 'payout_returned' | 'forfeiture' | 'reversal' | 'fee' | 'funding' | 'fx_conversion' | 'correction';

export interface PostingPlan {
  readonly entryType: EntryType;
  readonly debit: AccountRef;
  readonly credit: AccountRef;
  readonly descriptionCode: string;
  /** Entries posting to 5900 must carry the fraud-finding DR (database rule). */
  readonly needsDecisionRecord: boolean;
}

const EXPENSE_CODES: Readonly<Record<Exclude<LineType, 'adjustment_debit'>, string>> = {
  brief_time: '5010',
  brief_unit: '5011',
  overrun_top_up: '5012',
  qualification_time: '5020',
  training_time: '5030',
  calibration_time: '5040',
  review_time: '5050',
  screening_time: '5060',
  standby_time: '5065',
  outage_credit: '5066',
  fixed_unit: '5067',
  protected_premium: '5070',
  wind_down: '5080',
  late_credit: '5090',
  referral_bonus: '5091',
  adjustment_credit: '5095',
};

/** `E(t)`: the expense account of a credit line type. */
export function expenseAccount(lineType: LineType): AccountRef {
  return { code: lineType === 'adjustment_debit' ? '5095' : EXPENSE_CODES[lineType] };
}

/** Practitioner liability account of a line status. */
export function statusAccount(status: LineStatus, practitionerId: string): AccountRef {
  switch (status) {
    case 'submitted':
      return { code: '2010', practitionerId };
    case 'held':
      return { code: '2030', practitionerId };
    case 'included':
      return { code: '2040', practitionerId };
    default:
      return { code: '2020', practitionerId };
  }
}

export interface LineFacts {
  readonly lineType: LineType;
  readonly direction: 'credit' | 'debit';
  readonly practitionerId: string;
}

export interface EventContext {
  readonly event: LineStatus;
  readonly from: LineStatus | null;
  readonly isAccepted: boolean;
  /** For cash-side line events (paid, carried_forward). */
  readonly providerAccountId?: string;
  /** For `carried_forward`: true when the provider had debited our balance (attempt reached in_transit). */
  readonly cashLeftBalance?: boolean;
}

/** The single entry a line event posts, or null when it posts none (`accepted` while held). */
export function postingFor(line: LineFacts, ctx: EventContext): PostingPlan | null {
  const p = line.practitionerId;
  const E = expenseAccount(line.lineType);
  const plan = (entryType: EntryType, debit: AccountRef, credit: AccountRef, descriptionCode: string, needsDecisionRecord = false): PostingPlan => ({
    entryType, debit, credit, descriptionCode, needsDecisionRecord,
  });
  if (line.direction === 'debit') return debitPostingFor(line, ctx);
  switch (ctx.event) {
    case 'submitted':
      return ctx.from === null ? plan('accrual', E, { code: '2010', practitionerId: p }, 'pay.line.accrued') : null;
    case 'accepted':
      if (ctx.from === null) return plan('accrual', E, { code: '2020', practitionerId: p }, 'pay.line.accrued');
      if (ctx.from === 'submitted') return plan('acceptance', { code: '2010', practitionerId: p }, { code: '2020', practitionerId: p }, 'pay.line.accepted');
      return null; // accepted while held: flag only
    case 'held':
      return plan('hold', statusAccount(ctx.from ?? 'accepted', p), { code: '2030', practitionerId: p }, 'pay.line.held', true);
    case 'released':
      return plan('release', { code: '2030', practitionerId: p }, { code: ctx.isAccepted ? '2020' : '2010', practitionerId: p }, 'pay.line.released');
    case 'included':
      return plan('inclusion', { code: '2020', practitionerId: p }, { code: '2040', practitionerId: p }, 'pay.line.included');
    case 'paid':
      return plan('payout_settled', { code: '2040', practitionerId: p }, { code: '1030', providerAccountId: requireProvider(ctx) }, 'pay.line.paid');
    case 'carried_forward':
      if (ctx.from === 'paid') return plan('payout_returned', { code: '1020', providerAccountId: requireProvider(ctx) }, { code: '2020', practitionerId: p }, 'pay.line.returned');
      return plan('payout_failed', { code: '2040', practitionerId: p }, { code: '2020', practitionerId: p }, 'pay.line.carried_forward');
    case 'forfeited':
      return plan('forfeiture', { code: '2030', practitionerId: p }, { code: '5900' }, 'pay.line.forfeited', true);
    case 'superseded':
      return plan('reversal', statusAccount(ctx.from ?? 'accepted', p), E, 'pay.line.superseded');
  }
}

function debitPostingFor(line: LineFacts, ctx: EventContext): PostingPlan | null {
  const p = line.practitionerId;
  const memo: AccountRef = { code: '5095' };
  switch (ctx.event) {
    case 'accepted':
      return ctx.from === null ? { entryType: 'accrual', debit: memo, credit: memo, descriptionCode: 'pay.adjustment_debit.memo', needsDecisionRecord: true } : null;
    case 'included':
      return { entryType: 'inclusion', debit: { code: '2040', practitionerId: p }, credit: { code: '5900' }, descriptionCode: 'pay.adjustment_debit.offset', needsDecisionRecord: true };
    case 'paid':
      return { entryType: 'payout_settled', debit: { code: '1030', providerAccountId: requireProvider(ctx) }, credit: { code: '2040', practitionerId: p }, descriptionCode: 'pay.adjustment_debit.paid', needsDecisionRecord: true };
    case 'carried_forward':
      if (ctx.from === 'paid') return { entryType: 'reversal', debit: { code: '5900' }, credit: { code: '1020', providerAccountId: requireProvider(ctx) }, descriptionCode: 'pay.adjustment_debit.returned', needsDecisionRecord: true };
      return { entryType: 'reversal', debit: { code: '5900' }, credit: { code: '2040', practitionerId: p }, descriptionCode: 'pay.adjustment_debit.carried_forward', needsDecisionRecord: true };
    case 'superseded':
      return { entryType: 'reversal', debit: memo, credit: memo, descriptionCode: 'pay.adjustment_debit.superseded', needsDecisionRecord: true };
    default:
      return null;
  }
}

function requireProvider(ctx: EventContext): string {
  if (!ctx.providerAccountId) throw new Error('cash-side line events name the provider account');
  return ctx.providerAccountId;
}

/**
 * Order lines so a multi-line move never dips a non-negative account: money leaving 2040 moves debit lines first;
 * money arriving moves credit lines first.
 */
export function orderForMove<T extends { direction: 'credit' | 'debit' }>(lines: readonly T[], event: LineStatus): T[] {
  const debitFirst = event === 'paid' || event === 'carried_forward';
  return [...lines].sort((a, b) => {
    if (a.direction === b.direction) return 0;
    return (a.direction === 'debit') === debitFirst ? -1 : 1;
  });
}

/** Cash entries of an attempt (17 §2.2.7 posting rules for cash events). */
export function payoutSentPosting(providerAccountId: string): PostingPlan {
  return { entryType: 'payout_sent', debit: { code: '1030', providerAccountId }, credit: { code: '1020', providerAccountId }, descriptionCode: 'pay.payout.sent', needsDecisionRecord: false };
}

export function payoutFailedAfterDebitPosting(providerAccountId: string): PostingPlan {
  return { entryType: 'payout_failed', debit: { code: '1020', providerAccountId }, credit: { code: '1030', providerAccountId }, descriptionCode: 'pay.payout.failed_after_debit', needsDecisionRecord: false };
}

export function feePosting(providerAccountId: string): PostingPlan {
  return { entryType: 'fee', debit: { code: '5100', providerAccountId }, credit: { code: '1020', providerAccountId }, descriptionCode: 'pay.provider.fee', needsDecisionRecord: false };
}

export function fundingInitiatedPosting(providerAccountId: string, contractingEntityId: string): PostingPlan {
  return { entryType: 'funding', debit: { code: '1040', providerAccountId }, credit: { code: '1010', contractingEntityId }, descriptionCode: 'pay.funding.initiated', needsDecisionRecord: false };
}

export function fundingLandedPosting(providerAccountId: string): PostingPlan {
  return { entryType: 'funding', debit: { code: '1020', providerAccountId }, credit: { code: '1040', providerAccountId }, descriptionCode: 'pay.funding.landed', needsDecisionRecord: false };
}

export function fundsCommittedPosting(contractingEntityId: string): PostingPlan {
  return { entryType: 'funding', debit: { code: '1010', contractingEntityId }, credit: { code: '3010', contractingEntityId }, descriptionCode: 'pay.funding.committed', needsDecisionRecord: false };
}

/** Derived practitioner figures (17 §2.2.7, E-29, A-18). */
export const FIGURE_ACCOUNTS = { submitted: '2010', accepted: '2020', held: '2030', inPayment: '2040' } as const;
