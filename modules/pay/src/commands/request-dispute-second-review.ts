/** pay.RequestDisputeSecondReview (17 §3.4, §5.1; C4 lighter route): inside the window after a level-1 decision; a different person decides level 2. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { q } from '../infra/db';
import { addMessage, clockDefined, getDispute, tryStartClock } from './_disputes';
import { guarded, payFail, readParameter } from './_shared';

export const RequestDisputeSecondReview = defineCommand({
  name: 'pay.RequestDisputeSecondReview',
  input: z.object({ disputeId: z.uuid(), statement: z.string().trim().min(1).max(5000) }),
  output: z.object({ disputeId: z.uuid() }),
  consequential: false,
  errors: [PAY_ERRORS.reviewWindowClosed.code],
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d || d.practitionerId !== ctx.actor.practitionerId) return payFail('notFound');
      if (d.status !== 'resolved' || d.decisionLevel !== 1) return payFail('transitionInvalid', { status: d.status, level: d.decisionLevel });
      if (d.secondReviewWindowEndsAt !== null && Date.parse(d.secondReviewWindowEndsAt) < Date.parse(ctx.now)) return payFail('reviewWindowClosed');
      const decide = await readParameter(ctx, 'C5.dispute_decision_business_days');
      const defined = await clockDefined(ctx.tx, 'SLA-DISPUTE');
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.pay_disputes set status = 'in_second_review' where id = ${d.id} and status = 'resolved'`;
        await addMessage(w, { disputeId: d.id, authorKind: 'practitioner', authorUserId: ctx.actor.userId, kind: 'message', body: input.statement });
        const target = decide.ok && typeof decide.value.value === 'number' ? decide.value.value : null;
        const clock = await tryStartClock(w, defined, 'SLA-DISPUTE', 'pay_dispute_second_review', d.id, target, decide.ok ? decide.value.ref : null, d.practitionerId, null, ctx.actor.correlationId);
        if (clock) await q(w)`update pay.pay_disputes set sla_clock_id = ${clock.id} where id = ${d.id}`;
        return ok({ disputeId: d.id });
      });
    }),
});
