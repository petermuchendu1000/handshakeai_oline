/**
 * Applying a payout result to an attempt (17 §4.5, §4.6): walk the attempt status path in order, post the cash
 * journal entries once by idempotency key, move the item and its lines, and open a late incident when an item is
 * paid or fails after the published date. Shared by ApplyPayoutResult, ResolveUnknownPayout and the poll job.
 */
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { PayPayoutFailed, PayPayoutReturned, PayPayoutSucceeded, PayPayRunSent } from '@pantheons/contracts/pay';
import { attemptPath, failureClassOf, lateCauseOf, runStatusAfterSend } from '../domain/runs';
import { orderForMove, payoutFailedAfterDebitPosting, payoutSentPosting } from '../domain/posting-rules';
import type { AttemptStatus, FailureCode, ItemStatus } from '../domain/types';
import { q, type Tx } from '../infra/db';
import { ensureOpenPeriod, postEntry } from '../infra/journal';
import { getLines } from '../infra/lines';
import { type AttemptRow, getItem, getRun, insertAttemptEvent, itemsOfRun, moveItem, runItemLineRows, setRunStatus, updateAttempt } from '../infra/runs';
import { appendLineEvent, lineForEvent, payFail } from './_shared';
import { openLateIncident } from './_late';

const CASH_LEFT: ReadonlySet<AttemptStatus> = new Set<AttemptStatus>(['submitted', 'in_transit', 'paid']);

export interface ResultSpec {
  readonly to: AttemptStatus;
  readonly source: 'command' | 'webhook' | 'poll' | 'reconciliation';
  readonly providerEventRef: string | null;
  readonly providerTransferRef?: string | null;
  readonly providerPayoutRef?: string | null;
  readonly failureCode?: FailureCode | null;
  readonly providerFailureCode?: string | null;
  readonly destinationAmountMinor?: string | null;
  readonly destinationCurrency?: string | null;
  readonly providerFxRate?: string | null;
  readonly feeMinor?: string | null;
  readonly feeCurrency?: string | null;
  /** On a `failed` result: true when the item is done (definitive, practitioner action, or retries exhausted). A
   *  retryable failure before any money left the balance keeps the item `sending` for the next attempt. */
  readonly failTerminal?: boolean;
  readonly nextRetryAt?: string | null;
  readonly occurredAt: string;
}

const ITEM_FOR_ATTEMPT: Partial<Record<AttemptStatus, ItemStatus>> = { submitted: 'in_transit', in_transit: 'in_transit', paid: 'paid', failed: 'failed', returned: 'returned' };

export async function applyResult(ctx: CommandContext, w: Tx, attempt: AttemptRow, spec: ResultSpec): Promise<Result<{ applied: boolean }>> {
  if (spec.providerEventRef !== null && (await q(w)<{ n: number }[]>`select count(*)::int as n from pay.payout_attempt_events where payout_attempt_id = ${attempt.id} and provider_event_ref = ${spec.providerEventRef}`)[0]!.n > 0) {
    return ok({ applied: false });
  }
  const path = attemptPath(attempt.status, spec.to);
  if (path === null || path.length === 0) return ok({ applied: false });

  const item = await getItem(w, attempt.payRunItemId);
  if (!item) return payFail('notFound');
  const run = await getRun(w, item.payRunId);
  if (!run) return payFail('notFound');
  const providerAccountId = attempt.providerAccountId;
  const lineRows = await getLines(w, (await runItemLineRows(w, item.id)).map((l) => l.payLineId));
  const cashHadLeft = CASH_LEFT.has(attempt.status);

  const keepForRetry = spec.to === 'failed' && spec.failTerminal !== true && !cashHadLeft;
  let from: AttemptStatus = attempt.status;
  for (const to of path) {
    const fields: Record<string, unknown> = { status: to };
    if (to === 'submitted') { fields['submitted_at'] = spec.occurredAt; if (spec.providerTransferRef) fields['provider_transfer_ref'] = spec.providerTransferRef; if (spec.providerPayoutRef) fields['provider_payout_ref'] = spec.providerPayoutRef; }
    if (to === 'in_transit') fields['in_transit_at'] = spec.occurredAt;
    if (to === 'paid') fields['paid_at'] = spec.occurredAt;
    if (to === 'failed') { fields['failed_at'] = spec.occurredAt; fields['failure_code'] = spec.failureCode ?? 'other'; fields['failure_class'] = failureClassOf((spec.failureCode ?? 'other') as FailureCode); if (spec.providerFailureCode) fields['provider_failure_code'] = spec.providerFailureCode; if (spec.nextRetryAt) fields['next_retry_at'] = spec.nextRetryAt; }
    if (to === 'returned') fields['returned_at'] = spec.occurredAt;
    if (spec.destinationAmountMinor) fields['destination_amount_minor'] = spec.destinationAmountMinor;
    if (spec.destinationCurrency) fields['destination_currency'] = spec.destinationCurrency;
    if (spec.providerFxRate) fields['provider_fx_rate'] = spec.providerFxRate;
    if (spec.feeMinor) { fields['fee_minor'] = spec.feeMinor; fields['fee_currency'] = spec.feeCurrency ?? attempt.currency; }
    await updateAttempt(w, attempt.id, fields);

    let journalEntryId: string | null = null;
    await ensureOpenPeriod(w, ctx.now.slice(0, 7));
    if ((to === 'submitted' || to === 'in_transit') && !CASH_LEFT.has(from) && providerAccountId) {
      journalEntryId = await postEntry(w, payoutSentPosting(providerAccountId), attempt.amountMinor, attempt.currency, { sourceType: 'payout_attempt_event', sourceId: attempt.id, idempotencyKey: `pysent:${attempt.id}`, payoutAttemptId: attempt.id });
    }
    if (to === 'paid' && providerAccountId) {
      for (const l of orderForMove(lineRows, 'paid')) {
        const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'paid', idempotencyKey: `paid:${attempt.id}:${l.id}`, payRunId: run.id, payoutAttemptId: attempt.id, providerAccountId });
        if (!r.ok) return r;
      }
    }
    if ((to === 'failed' || to === 'returned') && providerAccountId) {
      if (cashHadLeft || to === 'returned') {
        journalEntryId = await postEntry(w, payoutFailedAfterDebitPosting(providerAccountId), attempt.amountMinor, attempt.currency, { sourceType: 'payout_attempt_event', sourceId: attempt.id, idempotencyKey: `pyback:${attempt.id}:${to}`, payoutAttemptId: attempt.id });
      }
      // A retryable failure before any money left the balance keeps the lines `included` for the next attempt.
      if (!keepForRetry) {
        for (const l of orderForMove(lineRows, 'carried_forward')) {
          const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'carried_forward', idempotencyKey: `cf:${attempt.id}:${to}:${l.id}`, payRunId: run.id, payoutAttemptId: attempt.id, providerAccountId });
          if (!r.ok) return r;
        }
      }
    }
    await insertAttemptEvent(w, { attemptId: attempt.id, from, to, source: spec.source, providerEventRef: spec.providerEventRef, journalEntryId, occurredAt: spec.occurredAt });
    from = to;
  }

  // Item status follows the attempt's terminal/stage status. A retryable failure keeps the item `sending`.
  const itemTarget = keepForRetry ? undefined : ITEM_FOR_ATTEMPT[spec.to];
  if (itemTarget && item.status !== itemTarget) {
    if (item.status === 'sending' && (itemTarget === 'in_transit' || itemTarget === 'paid')) { await moveItem(w, item.id, 'in_transit'); if (itemTarget === 'paid') await moveItem(w, item.id, 'paid'); }
    else if (item.status === 'in_transit' && itemTarget === 'paid') await moveItem(w, item.id, 'paid');
    else if (itemTarget === 'failed' && (item.status === 'sending' || item.status === 'in_transit')) await moveItem(w, item.id, 'failed');
    else if (itemTarget === 'returned' && item.status === 'paid') await moveItem(w, item.id, 'returned');
  }

  // Late incident when paid or (terminally) failed after the published date.
  if (spec.to === 'paid' || (spec.to === 'failed' && !keepForRetry)) {
    const payOn = run.scheduledPayOn;
    if (spec.occurredAt.slice(0, 10) > payOn) {
      await openLateIncident(ctx, w, { practitionerId: item.practitionerId, subjectType: 'pay_run_item', payRunItemId: item.id, holdId: null, scheduledPayOn: payOn, affectedAmountMinor: item.netMinor, currency: item.currency, cause: lateCauseOf(spec.failureCode ?? null) });
    }
  }

  // Run status after every live item is final or sent.
  const items = await itemsOfRun(w, run.id);
  const next = runStatusAfterSend(items.map((i) => i.status));
  if (next !== 'sending' && (run.status === 'sending' || run.status === 'late')) {
    await setRunStatus(w, run.id, next, { sent_at: ctx.now });
    const sent = items.filter((i) => i.status === 'paid' || i.status === 'in_transit').length;
    const failed = items.filter((i) => i.status === 'failed').length;
    const e = await ctx.emit(PayPayRunSent, { pay_run_id: formatTypedId('run', run.id), sent_count: sent, failed_count: failed, was_late: run.wasLate }, { aggregateId: run.id });
    if (!e.ok) return e;
  }

  if (spec.to === 'paid') { const e = await ctx.emit(PayPayoutSucceeded, { pay_run_item_id: formatTypedId('pri', item.id), amount: { amount_minor: item.netMinor.toString(), currency: item.currency }, rail: attempt.rail, paid_at: spec.occurredAt }, { aggregateId: item.id, subjectPractitionerId: item.practitionerId }); if (!e.ok) return e; }
  if (spec.to === 'failed' && !keepForRetry) { const e = await ctx.emit(PayPayoutFailed, { pay_run_item_id: formatTypedId('pri', item.id), failure_class: failureClassOf((spec.failureCode ?? 'other') as FailureCode) }, { aggregateId: item.id, subjectPractitionerId: item.practitionerId }); if (!e.ok) return e; }
  if (spec.to === 'returned') { const e = await ctx.emit(PayPayoutReturned, { pay_run_item_id: formatTypedId('pri', item.id), amount: { amount_minor: item.netMinor.toString(), currency: item.currency } }, { aggregateId: item.id, subjectPractitionerId: item.practitionerId }); if (!e.ok) return e; }
  return ok({ applied: true });
}
