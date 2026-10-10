/**
 * pay.SendPayRun (17 §4.5; A-16, R-119): at `send_not_before_at` the Workflow moves an approved (or late) run to
 * `sending` and creates one `created` payout attempt per included item. No provider call here — the attempt row is
 * committed first (intent before action). The `pay.payouts_enabled` kill switch pauses sending; the run waits and
 * late-pay compensation still applies.
 */
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PAY_ERRORS } from '../domain/errors';
import { attemptIdempotencyKey } from '../domain/runs';
import { newId } from '../infra/db';
import { getRun, insertAttempt, itemsOfRun, moveItem, setRunStatus } from '../infra/runs';
import { providerAccounts } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const SEND_PAY_RUN_JOB = 'pay.send_pay_run';

export const SendPayRun = defineCommand({
  name: 'pay.SendPayRun',
  input: z.object({ payRunId: uuid }),
  output: z.object({ payRunId: uuid, attemptsCreated: z.number().int(), paused: z.boolean() }),
  consequential: false,
  errors: [PAY_ERRORS.payoutsPaused.code, PAY_ERRORS.transitionInvalid.code],
  authorize: (actor) => isSystem(actor, SEND_PAY_RUN_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ payRunId: string; attemptsCreated: number; paused: boolean }>(async () => {
      const run = await getRun(ctx.tx, input.payRunId);
      if (!run) return payFail('notFound');
      if (run.status !== 'approved' && run.status !== 'late') return payFail('transitionInvalid', { status: run.status });
      if (Date.parse(ctx.now) < Date.parse(run.sendNotBeforeAt)) return payFail('transitionInvalid', { reason: 'before_send_window' });
      const flag = await ctx.flags.evaluate(['pay.payouts_enabled'] as const);
      if (flag['pay.payouts_enabled'] !== true) return payFail('payoutsPaused');
      const items = (await itemsOfRun(ctx.tx, run.id)).filter((i) => i.status === 'included');
      const accounts = new Map((await providerAccounts(ctx.tx, items.map((i) => i.providerAccountId).filter((x): x is string => x !== null))).map((a) => [a.id, a]));
      return ctx.asWriter('pay', async (w) => {
        await setRunStatus(w, run.id, 'sending', { sending_started_at: ctx.now });
        let created = 0;
        for (const item of items) {
          if (item.providerAccountId === null) continue;
          const acc = accounts.get(item.providerAccountId);
          if (!acc) continue;
          const attemptId = newId(ctx.now);
          const objectType = acc.product === 'connect' ? 'stripe_transfer' : acc.product === 'global_payouts' ? 'stripe_outbound_payment' : 'wise_transfer';
          await moveItem(w, item.id, 'sending');
          await insertAttempt(w, { id: attemptId, payRunItemId: item.id, attemptNo: 1, idempotencyKey: attemptIdempotencyKey(formatTypedId('pyt', attemptId)), providerAccountId: item.providerAccountId, rail: acc.provider === 'stripe' ? (acc.product === 'connect' ? 'stripe_connect' : 'stripe_global_payouts') : 'wise', providerObjectType: objectType, ourReference: formatTypedId('pyt', attemptId), amountMinor: item.netMinor, currency: item.currency });
          created++;
        }
        return ok({ payRunId: run.id, attemptsCreated: created, paused: false });
      });
    }),
});
