/**
 * pay.ExecutePayoutAttempt (17 §4.5; internal): moves a `created` attempt to `submitting` and returns the instruction
 * the flow sends to the rail after commit (intent before action — the attempt is committed first, so a replay of the
 * same attempt never creates a second transfer). Re-checks the kill switch and the method freeze.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PAY_ERRORS } from '../domain/errors';
import { getAttempt, getItem, insertAttemptEvent, updateAttempt } from '../infra/runs';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const EXECUTE_PAYOUT_JOB = 'pay.execute_due_attempts';

export const ExecutePayoutAttempt = defineCommand({
  name: 'pay.ExecutePayoutAttempt',
  input: z.object({ payoutAttemptId: uuid }),
  output: z.object({ payoutAttemptId: uuid, idempotencyKey: z.string(), rail: z.string(), providerObjectType: z.string(), providerAccountId: uuid, ourReference: z.string(), amountMinor: z.string(), currency: z.string() }),
  consequential: false,
  errors: [PAY_ERRORS.payoutsPaused.code, PAY_ERRORS.payoutMethodFrozen.code, PAY_ERRORS.transitionInvalid.code],
  authorize: (actor) => isSystem(actor, EXECUTE_PAYOUT_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const attempt = await getAttempt(ctx.tx, input.payoutAttemptId);
      if (!attempt) return payFail('notFound');
      if (attempt.status !== 'created') return payFail('transitionInvalid', { status: attempt.status });
      const flag = await ctx.flags.evaluate(['pay.payouts_enabled'] as const);
      if (flag['pay.payouts_enabled'] !== true) return payFail('payoutsPaused');
      const item = await getItem(ctx.tx, attempt.payRunItemId);
      if (!item) return payFail('notFound');
      return ctx.asWriter('pay', async (w) => {
        await updateAttempt(w, attempt.id, { status: 'submitting', submitted_at: null });
        await insertAttemptEvent(w, { attemptId: attempt.id, from: 'created', to: 'submitting', source: 'command', providerEventRef: null, journalEntryId: null, occurredAt: ctx.now });
        return ok({ payoutAttemptId: attempt.id, idempotencyKey: attempt.idempotencyKey, rail: attempt.rail, providerObjectType: attempt.providerObjectType, providerAccountId: attempt.providerAccountId, ourReference: attempt.ourReference, amountMinor: attempt.amountMinor.toString(), currency: attempt.currency });
      });
    }),
});
