/** pay.AddDisputeInformation (17 §3.4, §5.1; E-32): the practitioner adds a message; a `needs_input` query returns to finance and its clock resumes. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { q } from '../infra/db';
import { addMessage, getDispute } from './_disputes';
import { guarded, payFail } from './_shared';

export const AddDisputeInformation = defineCommand({
  name: 'pay.AddDisputeInformation',
  input: z.object({ disputeId: z.uuid(), message: z.string().trim().min(1).max(5000), attachmentFileIds: z.array(z.uuid()).max(5).default([]) }),
  output: z.object({ disputeId: z.uuid(), status: z.string() }),
  consequential: false,
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d || d.practitionerId !== ctx.actor.practitionerId) return payFail('notFound');
      if (d.status === 'resolved' || d.status === 'withdrawn') return payFail('transitionInvalid', { status: d.status });
      return ctx.asWriter('pay', async (w) => {
        await addMessage(w, { disputeId: d.id, authorKind: 'practitioner', authorUserId: ctx.actor.userId, kind: 'message', body: input.message, attachmentFileIds: input.attachmentFileIds });
        let status: string = d.status;
        if (d.status === 'needs_input') {
          await q(w)`update pay.pay_disputes set status = 'with_finance' where id = ${d.id} and status = 'needs_input'`;
          status = 'with_finance';
          if (d.slaClockId) await q(w)`select platform.resume_clock(${d.slaClockId}::uuid, null, 'practitioner', ${ctx.actor.userId}::uuid, ${ctx.actor.correlationId}::uuid)`;
        }
        return ok({ disputeId: d.id, status });
      });
    }),
});
