/**
 * pay.SettlePayeeBalance (17 §4.15; C5, X7): a `closure_pending` payee with nothing owed, no open hold and no open
 * query is closed; `pay.balance.settled` unblocks 10's deletion. The DB guard re-checks the invariant. Closure never
 * forfeits pay (C5): the payee keeps its pseudonymous id so the books stay consistent.
 */
import { PayBalanceSettled } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PAY_ERRORS } from '../domain/errors';
import { setPayeeStatus, getPayee } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const SETTLE_PAYEE_JOB = 'pay.settle_payee_balances';

export const SettlePayeeBalance = defineCommand({
  name: 'pay.SettlePayeeBalance',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ practitionerId: uuid, settled: z.boolean() }),
  consequential: false,
  errors: [PAY_ERRORS.closureBlockedWhileOwed.code],
  authorize: (actor) => isSystem(actor, SETTLE_PAYEE_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ practitionerId: string; settled: boolean }>(async () => {
      const payee = await getPayee(ctx.tx, input.practitionerId);
      if (!payee) return payFail('notFound');
      if (payee.status === 'closed') return ok({ practitionerId: input.practitionerId, settled: true });
      if (payee.status !== 'closure_pending') return payFail('transitionInvalid', { status: payee.status });
      return ctx.asWriter('pay', async (w) => {
        const n = await setPayeeStatus(w, input.practitionerId, 'closed', { settledAt: ctx.now });
        if (n === 0) return payFail('closureBlockedWhileOwed');
        const e = await ctx.emit(PayBalanceSettled, { practitioner_id: input.practitionerId, settled_at: ctx.now }, { aggregateId: input.practitionerId, subjectPractitionerId: input.practitionerId });
        if (!e.ok) return e;
        return ok({ practitionerId: input.practitionerId, settled: true });
      });
    }),
});
