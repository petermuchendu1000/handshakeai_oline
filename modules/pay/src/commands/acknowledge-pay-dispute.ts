/** pay.AcknowledgePayDispute (17 §3.4, §5.1; A-19): finance takes ownership; E-32 shows the role and first name. */
import { PayDisputeAcknowledged } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { canDecideDisputes } from '../domain/authz';
import { q } from '../infra/db';
import { getDispute } from './_disputes';
import { guarded, payFail, practitionerOfUser } from './_shared';

export const AcknowledgePayDispute = defineCommand({
  name: 'pay.AcknowledgePayDispute',
  input: z.object({ disputeId: z.uuid() }),
  output: z.object({ disputeId: z.uuid() }),
  consequential: false,
  authorize: (actor) => canDecideDisputes(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d) return payFail('notFound');
      if (d.status !== 'received') return payFail('transitionInvalid', { status: d.status });
      if ((await practitionerOfUser(ctx.tx, ctx.actor.userId)) === d.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.pay_disputes set status = 'with_finance', assigned_to = ${ctx.actor.userId} where id = ${d.id} and status = 'received'`;
        const e = await ctx.emit(PayDisputeAcknowledged, { pay_dispute_id: formatTypedId('pqy', d.id) }, { aggregateId: d.id, subjectPractitionerId: d.practitionerId });
        return e.ok ? ok({ disputeId: d.id }) : e;
      });
    }),
});
