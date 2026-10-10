/**
 * pay.RetryPayout (17 §4.6): after an attempt fails `retryable` and attempts remain (`pay.payout_max_attempts`), a
 * new `created` attempt is made for the item with a fresh idempotency key. Definitive and practitioner-action
 * failures are not retried here (the lines carry forward to the next run once the cause is fixed).
 */
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PAY_ERRORS } from '../domain/errors';
import { attemptIdempotencyKey } from '../domain/runs';
import { isFinancePreparer } from '../domain/authz';
import { newId } from '../infra/db';
import { getItem, insertAttempt, lastAttempt, moveItem } from '../infra/runs';
import { providerAccounts } from '../infra/payees';
import { guarded, numberParam, payFail } from './_shared';

const uuid = z.uuid();
export const RETRY_PAYOUT_JOB = 'pay.retry_payouts';

export const RetryPayout = defineCommand({
  name: 'pay.RetryPayout',
  input: z.object({ payRunItemId: uuid }),
  output: z.object({ payoutAttemptId: uuid, attemptNo: z.number().int() }),
  consequential: false,
  errors: [PAY_ERRORS.retriesExhausted.code, PAY_ERRORS.transitionInvalid.code],
  authorize: (actor) => isSystem(actor, RETRY_PAYOUT_JOB) || isSystem(actor) || isFinancePreparer(actor),
  handler: (ctx, input) =>
    guarded<{ payoutAttemptId: string; attemptNo: number }>(async () => {
      const item = await getItem(ctx.tx, input.payRunItemId);
      if (!item) return payFail('notFound');
      const last = await lastAttempt(ctx.tx, item.id);
      if (!last || last.status !== 'failed') return payFail('transitionInvalid', { reason: 'last_not_failed' });
      if (last.failureClass !== 'retryable') return payFail('transitionInvalid', { reason: 'not_retryable' });
      const max = await numberParam(ctx, 'pay.payout_max_attempts');
      if (!max.ok) return max;
      if (last.attemptNo >= max.value) return payFail('retriesExhausted');
      if (item.providerAccountId === null) return payFail('transitionInvalid', { reason: 'no_provider_account' });
      const acc = (await providerAccounts(ctx.tx, [item.providerAccountId]))[0];
      if (!acc) return payFail('notFound', { reason: 'provider_account' });
      const attemptId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        if (item.status === 'failed') await moveItem(w, item.id, 'sending');
        await insertAttempt(w, { id: attemptId, payRunItemId: item.id, attemptNo: last.attemptNo + 1, idempotencyKey: attemptIdempotencyKey(formatTypedId('pyt', attemptId)), providerAccountId: item.providerAccountId as string, rail: last.rail, providerObjectType: last.providerObjectType, ourReference: formatTypedId('pyt', attemptId), amountMinor: item.netMinor, currency: item.currency });
        return ok({ payoutAttemptId: attemptId, attemptNo: last.attemptNo + 1 });
      });
    }),
});
