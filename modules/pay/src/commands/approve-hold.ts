/**
 * pay.ApproveHold (17 §3.3, §5.1; C5, X4, PAY-I11): the second person activates a proposed hold. The approver is a
 * human `finance_approver`, not the proposer and not in 18's conflict exclusions for the basis (the database checks
 * both). Lines move to `held` (JE to 2030), `SLA-HOLD-REVIEW` starts with the target from
 * `C5.hold_review_sla_business_days` (no target, no clock: the hold cannot activate, fail closed), DR
 * `PAY-HOLD/approve`, `pay.hold.created`.
 */
import { PayHoldCreated } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { moneyJson } from '../domain/money';
import { q } from '../infra/db';
import { getLines } from '../infra/lines';
import { getHold } from './_holds';
import { appendLineEvent, guarded, lineForEvent, numberParam, payFail, practitionerOfUser, readParameter } from './_shared';

export const ApproveHold = defineCommand({
  name: 'pay.ApproveHold',
  input: z.object({ holdId: z.uuid(), reasoning: z.string().min(10).max(4000) }),
  output: z.object({ holdId: z.uuid(), decisionRecordId: z.uuid(), slaDueAt: z.string() }),
  consequential: true,
  reasonFamily: 'PAY-HOLD',
  commitments: ['C5'],
  errors: [PAY_ERRORS.secondApproverRequired.code, PAY_ERRORS.holdRequiresCase.code],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const hold = await getHold(ctx.tx, input.holdId);
      if (!hold) return payFail('notFound');
      if (hold.status !== 'proposed') return payFail('transitionInvalid', { status: hold.status });
      if (hold.proposedBy === ctx.actor.userId) return payFail('secondApproverRequired');
      if ((await practitionerOfUser(ctx.tx, ctx.actor.userId)) === hold.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      const target = await numberParam(ctx, 'C5.hold_review_sla_business_days');
      if (!target.ok) return target;
      const ref = await readParameter(ctx, 'C5.hold_review_sla_business_days');
      const lines = (await getLines(ctx.tx, hold.lineIds)).filter((l) => l.status !== null && ['submitted', 'accepted', 'released', 'carried_forward'].includes(l.status));
      if (lines.length === 0) return payFail('lineInApprovedRun', { reason: 'no_holdable_lines' });
      const amount = lines.reduce((s, l) => s + l.amountMinor, 0n);
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({
          action: 'PAY-HOLD/approve', reasonCode: hold.reasonCode, reasoning: input.reasoning, subject: { type: 'pay_hold', id: hold.id },
          subjectPractitionerId: hold.practitionerId, case: { type: hold.basisType, id: hold.basisId }, commitments: ['C5'],
          ...(hold.proposedBy !== '00000000-0000-0000-0000-000000000000' ? { secondApproverUserId: hold.proposedBy } : {}),
          reviewRoute: { type: hold.basisType, slaCode: 'SLA-HOLD-REVIEW' },
        });
        if (!dr.ok) return dr;
        const clock = await q(w)<{ id: string; due_at: Date }[]>`
          select c.id, c.due_at from platform.sla_clocks c
           where c.id = platform.start_clock('SLA-HOLD-REVIEW', 'pay_hold', ${hold.id}::uuid, ${target.value}::int, ${ref.ok ? ref.value.ref : 'C5.hold_review_sla_business_days'},
                                             null, null, ${hold.practitionerId}::uuid, null, ${toUuid(dr.value.decisionRecordId)}::uuid, 'staff', ${ctx.actor.userId}::uuid, ${ctx.actor.correlationId}::uuid)`;
        const c = clock[0];
        if (!c) return payFail('notConfigured', { reason: 'SLA-HOLD-REVIEW' });
        await q(w)`update pay.holds set status = 'active', approved_by = ${ctx.actor.userId}, approved_dr_id = ${toUuid(dr.value.decisionRecordId)}, activated_at = ${ctx.now}::timestamptz,
                     hold_sla_clock_id = ${c.id}, held_amount_minor = ${amount.toString()} where id = ${hold.id} and status = 'proposed'`;
        for (const l of lines) {
          const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'held', idempotencyKey: `hold:${hold.id}:${l.id}`, holdId: hold.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
          if (!r.ok) return r;
        }
        const e = await ctx.emit(PayHoldCreated, {
          hold_id: formatTypedId('hld', hold.id), basis_type: hold.basisType, basis_id: hold.basisId, amount: moneyJson(amount, hold.currency), line_count: lines.length,
          dr_id: toUuid(dr.value.decisionRecordId), sla_due_on: c.due_at.toISOString().slice(0, 10),
        }, { aggregateId: hold.id, subjectPractitionerId: hold.practitionerId });
        if (!e.ok) return e;
        return ok({ holdId: hold.id, decisionRecordId: toUuid(dr.value.decisionRecordId), slaDueAt: c.due_at.toISOString() });
      });
    }),
});
