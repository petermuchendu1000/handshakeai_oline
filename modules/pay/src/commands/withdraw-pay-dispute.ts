/** pay.WithdrawPayDispute (17 §3.4, §5.1; E-32): the practitioner withdraws an undecided query; its clock stops. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { q } from '../infra/db';
import { getDispute } from './_disputes';
import { stopClock } from './_holds';
import { guarded, payFail } from './_shared';

export const WithdrawPayDispute = defineCommand({
  name: 'pay.WithdrawPayDispute',
  input: z.object({ disputeId: z.uuid() }),
  output: z.object({ disputeId: z.uuid() }),
  consequential: false,
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d || d.practitionerId !== ctx.actor.practitionerId) return payFail('notFound');
      if (!['received', 'with_finance', 'needs_input'].includes(d.status)) return payFail('transitionInvalid', { status: d.status });
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.pay_disputes set status = 'withdrawn' where id = ${d.id} and status in ('received','with_finance','needs_input')`;
        await stopClock(w, d.slaClockId, 'withdrawn', ctx.actor.correlationId);
        return ok({ disputeId: d.id });
      });
    }),
});
