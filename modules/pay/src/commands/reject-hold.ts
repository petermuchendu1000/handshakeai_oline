/** pay.RejectHold (17 §3.3, §5.1): the second person rejects a proposal; no line is touched. DR `PAY-HOLD/reject`. */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { q } from '../infra/db';
import { getHold } from './_holds';
import { guarded, payFail } from './_shared';

export const RejectHold = defineCommand({
  name: 'pay.RejectHold',
  input: z.object({ holdId: z.uuid(), reasoning: z.string().min(10).max(4000) }),
  output: z.object({ holdId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PAY-HOLD',
  commitments: ['C5'],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const hold = await getHold(ctx.tx, input.holdId);
      if (!hold) return payFail('notFound');
      if (hold.status !== 'proposed') return payFail('transitionInvalid', { status: hold.status });
      if (hold.proposedBy === ctx.actor.userId) return payFail('secondApproverRequired');
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'PAY-HOLD/reject', reasonCode: 'PAY-HOLD/proposal_rejected', reasoning: input.reasoning, subject: { type: 'pay_hold', id: hold.id }, subjectPractitionerId: hold.practitionerId, commitments: ['C5'] });
        if (!dr.ok) return dr;
        await q(w)`update pay.holds set status = 'rejected', approved_by = ${ctx.actor.userId}, approved_dr_id = ${toUuid(dr.value.decisionRecordId)} where id = ${hold.id} and status = 'proposed'`;
        return ok({ holdId: hold.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
