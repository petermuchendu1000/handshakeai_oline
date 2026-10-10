/**
 * pay.RenewHold (17 §3.3, §4.8 item 3; 35 R-106): after an `SLA-HOLD-REVIEW` breach a `finance_approver` may renew a
 * hold once, with a DR citing new evidence; the clock is extended to a new due date. A second renewal is refused and
 * the sweep releases the hold. The breach stays counted either way.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { q } from '../infra/db';
import { getHold } from './_holds';
import { guarded, payFail } from './_shared';

export const RenewHold = defineCommand({
  name: 'pay.RenewHold',
  input: z.object({ holdId: z.uuid(), newDueAt: z.string(), reasoning: z.string().min(20).max(4000), evidenceItemIds: z.array(z.uuid()).min(1).max(20) }),
  output: z.object({ holdId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PAY-HOLD',
  commitments: ['C5'],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const hold = await getHold(ctx.tx, input.holdId);
      if (!hold || hold.status !== 'active' || hold.holdSlaClockId === null) return payFail('transitionInvalid');
      const ext = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from platform.sla_clock_events where clock_id = ${hold.holdSlaClockId} and event_type = 'extended'`;
      if ((ext[0]?.n ?? 0) > 0) return payFail('holdOutsideSla', { reason: 'renewed_once' });
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'PAY-HOLD/renew', reasonCode: 'PAY-HOLD/renewed_new_evidence', reasoning: input.reasoning, subject: { type: 'pay_hold', id: hold.id }, subjectPractitionerId: hold.practitionerId, commitments: ['C5'], evidence: input.evidenceItemIds.map((id) => ({ evidenceItemId: id, visible: true })) });
        if (!dr.ok) return dr;
        await q(w)`select platform.extend_clock(${hold.holdSlaClockId}::uuid, ${input.newDueAt}::timestamptz, 'renewed_new_evidence', ${toUuid(dr.value.decisionRecordId)}::uuid, 'staff', ${ctx.actor.userId}::uuid, ${ctx.actor.correlationId}::uuid)`;
        return ok({ holdId: hold.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
