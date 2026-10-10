/**
 * pay.RequestDisputeInformation (17 §3.4, §5.1): finance asks the practitioner for more; the query moves to
 * `needs_input` and its clock pauses with reason `waiting_for_practitioner` and a DR `CLOCK/pay_dispute_pause` (§12.2).
 */
import { PayDisputeInformationRequested } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canDecideDisputes } from '../domain/authz';
import { q } from '../infra/db';
import { addMessage, getDispute } from './_disputes';
import { guarded, payFail } from './_shared';

export const RequestDisputeInformation = defineCommand({
  name: 'pay.RequestDisputeInformation',
  input: z.object({ disputeId: z.uuid(), message: z.string().trim().min(1).max(5000) }),
  output: z.object({ disputeId: z.uuid() }),
  consequential: false,
  authorize: (actor) => canDecideDisputes(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d) return payFail('notFound');
      if (d.status !== 'with_finance') return payFail('transitionInvalid', { status: d.status });
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.pay_disputes set status = 'needs_input' where id = ${d.id} and status = 'with_finance'`;
        await addMessage(w, { disputeId: d.id, authorKind: 'staff', authorUserId: ctx.actor.userId, kind: 'information_request', body: input.message });
        if (d.slaClockId) {
          const dr = await ctx.recordDecision({ action: 'CLOCK/pay_dispute_pause', reasonCode: 'CLOCK/waiting_for_practitioner', reasoning: 'Clock paused while finance waits for the practitioner\'s information.', subject: { type: 'pay_dispute', id: d.id }, subjectPractitionerId: d.practitionerId, commitments: ['C5'] });
          if (!dr.ok) return dr;
          await q(w)`select platform.pause_clock(${d.slaClockId}::uuid, 'waiting_for_practitioner', ${toUuid(dr.value.decisionRecordId)}::uuid, 'staff', ${ctx.actor.userId}::uuid, ${ctx.actor.correlationId}::uuid)`;
        }
        const e = await ctx.emit(PayDisputeInformationRequested, { pay_dispute_id: formatTypedId('pqy', d.id) }, { aggregateId: d.id, subjectPractitionerId: d.practitionerId });
        return e.ok ? ok({ disputeId: d.id }) : e;
      });
    }),
});
