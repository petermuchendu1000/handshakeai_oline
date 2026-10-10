/**
 * pay.DecidePayDispute (17 §3.4, §4.9, §5.1; C5, C4): level 1 by finance, level 2 by a `finance_approver` who did not
 * decide level 1 (`PAY.SECOND_REVIEWER_REQUIRED`). In the same transaction: a credit adjustment for any amount owed and
 * the release of held lines the query covers; the clock stops; DR `PAY-ADJ/dispute_outcome` with the calculation and
 * rule; a decision notice in the thread; `pay.dispute.decided`. The review route stays open (E-32 never says closed
 * without an action available).
 */
import { PayDisputeDecided } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canDecideDisputes, isFinanceApprover } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { outcomeFor, twoPersonOk } from '../domain/holds-disputes';
import { moneyJson } from '../domain/money';
import { q } from '../infra/db';
import { writeAdjustment } from './_adjust';
import { addMessage, getDispute } from './_disputes';
import { getHold, releaseHoldLines, stopClock } from './_holds';
import { guarded, numberParam, payFail, practitionerOfUser } from './_shared';

export const DecidePayDispute = defineCommand({
  name: 'pay.DecidePayDispute',
  input: z.object({
    disputeId: z.uuid(),
    creditMinor: z.string().regex(/^(0|[1-9][0-9]*)$/).default('0'),
    creditReason: z.enum(['time_underpaid', 'rate_underpaid', 'work_missing', 'dispute_outcome']).default('dispute_outcome'),
    releaseHolds: z.boolean().default(false),
    reasoning: z.string().trim().min(20).max(5000),
    ruleCited: z.string().trim().min(1).max(300),
    secondApproverUserId: z.uuid().nullable().default(null),
  }),
  output: z.object({ disputeId: z.uuid(), outcome: z.string(), level: z.number().int(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PAY-ADJ',
  commitments: ['C5'],
  errors: [PAY_ERRORS.secondReviewerRequired.code, PAY_ERRORS.secondApproverRequired.code],
  authorize: (actor) => canDecideDisputes(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d) return payFail('notFound');
      if (d.status !== 'with_finance' && d.status !== 'in_second_review') return payFail('transitionInvalid', { status: d.status });
      if ((await practitionerOfUser(ctx.tx, ctx.actor.userId)) === d.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      const level = d.status === 'in_second_review' ? 2 : 1;
      if (level === 2 && (!isFinanceApprover(ctx.actor) || d.decidedBy === ctx.actor.userId)) return payFail('secondReviewerRequired');
      const credit = BigInt(input.creditMinor);
      if (credit > 0n) {
        const threshold = await numberParam(ctx, 'pay.adjustment_two_person_threshold_minor');
        if (!threshold.ok) return threshold;
        if (credit > BigInt(threshold.value) && !twoPersonOk({ actorUserId: ctx.actor.userId, otherUserId: input.secondApproverUserId, actorIsSubject: false })) return payFail('secondApproverRequired');
      }
      const holds = input.releaseHolds
        ? await q(ctx.tx)<{ hold_id: string }[]>`select distinct s.hold_id from pay.pay_dispute_lines dl join pay.pay_line_states s on s.pay_line_id = dl.pay_line_id where dl.pay_dispute_id = ${d.id} and s.status = 'held' and s.hold_id is not null`
        : [];
      const outcome = outcomeFor(credit, holds.length > 0, d.expectedAmountMinor);
      const windowDays = await numberParam(ctx, 'C5.dispute_second_review_window_days');
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({
          action: 'PAY-ADJ/dispute_outcome', reasonCode: 'PAY-ADJ/dispute_outcome', reasoning: input.reasoning, subject: { type: 'pay_dispute', id: d.id },
          subjectPractitionerId: d.practitionerId, commitments: ['C5'], facts: { level, outcome, credit_minor: credit.toString(), currency: d.currency, rule: input.ruleCited },
          reviewRoute: { type: level === 1 ? 'pay_dispute_second_review' : 'appeal', slaCode: level === 1 ? 'SLA-DISPUTE' : 'SLA-APPEAL' },
          ...(input.secondApproverUserId && credit > 0n ? { secondApproverUserId: input.secondApproverUserId } : {}),
        });
        if (!dr.ok) return dr;
        if (credit > 0n) {
          const firstLine = await q(w)<{ pay_line_id: string }[]>`select pay_line_id from pay.pay_dispute_lines where pay_dispute_id = ${d.id} order by pay_line_id limit 1`;
          const a = await writeAdjustment(ctx, w, { practitionerId: d.practitionerId, direction: 'credit', amountMinor: credit, currency: d.currency, reasonCode: input.creditReason, relatedLineId: firstLine[0]?.pay_line_id ?? null, disputeId: d.id, remedyId: null, fraudFindingId: null, decisionRecordId: toUuid(dr.value.decisionRecordId), requestedBy: ctx.actor.userId as string, approvedBy: input.secondApproverUserId });
          if (!a.ok) return a;
        }
        for (const h of holds) {
          const hold = await getHold(w, h.hold_id);
          if (hold && hold.status === 'active') {
            const r = await releaseHoldLines(ctx, w, hold, null, toUuid(dr.value.decisionRecordId));
            if (!r.ok) return r;
          }
        }
        const windowEnd = windowDays.ok ? new Date(Date.parse(ctx.now) + windowDays.value * 86_400_000).toISOString() : null;
        await q(w)`update pay.pay_disputes set status = 'resolved', outcome = ${outcome}, decision_level = ${level}, decided_by = ${ctx.actor.userId},
                     decision_dr_id = ${toUuid(dr.value.decisionRecordId)}, second_reviewer_id = ${level === 2 ? ctx.actor.userId : null},
                     second_review_window_ends_at = ${level === 1 ? windowEnd : null}
                    where id = ${d.id} and status in ('with_finance','in_second_review')`;
        await addMessage(w, { disputeId: d.id, authorKind: 'staff', authorUserId: ctx.actor.userId, kind: 'decision_notice', body: `${input.reasoning}\n\nRule: ${input.ruleCited}` });
        await stopClock(w, d.slaClockId, 'decided', ctx.actor.correlationId);
        const e = await ctx.emit(PayDisputeDecided, { pay_dispute_id: formatTypedId('pqy', d.id), level, outcome, amount_changed: moneyJson(credit, d.currency), dr_id: toUuid(dr.value.decisionRecordId) }, { aggregateId: d.id, subjectPractitionerId: d.practitionerId });
        if (!e.ok) return e;
        return ok({ disputeId: d.id, outcome, level, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
