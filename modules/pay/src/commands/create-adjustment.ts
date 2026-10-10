/**
 * pay.CreateAdjustment (17 §5.1; C5, X3): a staff correction or a system remedy as one adjustment line. Credits need
 * a reason sentence and a second person above `pay.adjustment_two_person_threshold_minor`; a debit needs a recorded
 * fraud finding for this practitioner, a second person and must not exceed the unpaid accepted balance. DR `PAY-ADJ`.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinancePreparer, isPayJobOrConsumer } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { twoPersonOk } from '../domain/holds-disputes';
import { newId } from '../infra/db';
import { accountBalance } from '../infra/journal';
import { fraudFindingActive, NIL_UUID, writeAdjustment } from './_adjust';
import { guarded, numberParam, payFail, practitionerOfUser } from './_shared';

const uuid = z.uuid();

/**
 * The commitments each adjustment reason binds, as the seeded `PAY-ADJ` reason codes declare them: a DR may add to
 * that set but never drop one (`standing.record_decision` → `STANDING.COMMITMENTS_REMOVED`). Every adjustment is C5
 * pay; correcting unpaid or missing work is also C1, an underpaid rate C3, and a remedy payment C4.
 */
const DR_COMMITMENTS = {
  time_underpaid: ['C1', 'C5'],
  rate_underpaid: ['C3', 'C5'],
  work_missing: ['C1', 'C5'],
  remedy_compensation: ['C4', 'C5'],
  dispute_outcome: ['C5'],
  fraud_offset: ['C5'],
} as const;

export const CreateAdjustment = defineCommand({
  name: 'pay.CreateAdjustment',
  input: z.object({
    practitionerId: uuid,
    direction: z.enum(['credit', 'debit']),
    amountMinor: z.string().regex(/^[1-9][0-9]*$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    reasonCode: z.enum(['time_underpaid', 'rate_underpaid', 'work_missing', 'remedy_compensation', 'dispute_outcome', 'fraud_offset']),
    reasoning: z.string().min(10).max(4000),
    relatedLineId: uuid.nullable().default(null),
    disputeId: uuid.nullable().default(null),
    remedyId: uuid.nullable().default(null),
    fraudFindingId: uuid.nullable().default(null),
    secondApproverUserId: uuid.nullable().default(null),
    idempotencyKey: z.string().min(8).max(120),
  }),
  output: z.object({ adjustmentId: uuid, lineId: uuid, decisionRecordId: uuid }),
  consequential: true,
  reasonFamily: 'PAY-ADJ',
  commitments: ['C5'],
  errors: [PAY_ERRORS.negativeAdjustmentRequiresFraudFinding.code, PAY_ERRORS.secondApproverRequired.code, PAY_ERRORS.debitExceedsUnpaidBalance.code],
  authorize: (actor) => isFinancePreparer(actor) || isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const amount = BigInt(input.amountMinor);
      const isStaff = ctx.actor.kind === 'staff';
      if (isStaff && (await practitionerOfUser(ctx.tx, ctx.actor.userId)) === input.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      if (input.direction === 'debit') {
        if (!isStaff || input.fraudFindingId === null || input.reasonCode !== 'fraud_offset') return payFail('negativeAdjustmentRequiresFraudFinding');
        if (!(await fraudFindingActive(ctx.tx, input.practitionerId, input.fraudFindingId))) return payFail('negativeAdjustmentRequiresFraudFinding');
        const accepted = await accountBalance(ctx.tx, '2020', input.currency, { practitionerId: input.practitionerId });
        if (amount > accepted) return payFail('debitExceedsUnpaidBalance');
      } else if (input.reasonCode === 'fraud_offset') {
        return payFail('validation', { reason: 'fraud_offset_is_a_debit' });
      }
      let needsSecond = input.direction === 'debit';
      if (isStaff && input.direction === 'credit') {
        const threshold = await numberParam(ctx, 'pay.adjustment_two_person_threshold_minor');
        if (!threshold.ok) return threshold;
        needsSecond = amount > BigInt(threshold.value);
      }
      if (needsSecond && !twoPersonOk({ actorUserId: ctx.actor.userId, otherUserId: input.secondApproverUserId, actorIsSubject: false })) return payFail('secondApproverRequired');
      const adjustmentId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({
          action: input.direction === 'debit' ? 'PAY-ADJ/debit' : input.reasonCode === 'dispute_outcome' ? 'PAY-ADJ/dispute_outcome' : 'PAY-ADJ/credit',
          reasonCode: `PAY-ADJ/${input.reasonCode}`, reasoning: input.reasoning, subject: { type: 'pay_adjustment', id: adjustmentId },
          subjectPractitionerId: input.practitionerId, commitments: [...DR_COMMITMENTS[input.reasonCode]],
          ...(input.secondApproverUserId && needsSecond ? { secondApproverUserId: input.secondApproverUserId } : {}),
          facts: { amount_minor: input.amountMinor, currency: input.currency, direction: input.direction, idempotency_key: input.idempotencyKey },
        });
        if (!dr.ok) return dr;
        const r = await writeAdjustment(ctx, w, {
          practitionerId: input.practitionerId, direction: input.direction, amountMinor: amount, currency: input.currency, reasonCode: input.reasonCode,
          relatedLineId: input.relatedLineId, disputeId: input.disputeId, remedyId: input.remedyId, fraudFindingId: input.fraudFindingId,
          decisionRecordId: toUuid(dr.value.decisionRecordId), requestedBy: ctx.actor.userId ?? NIL_UUID, approvedBy: needsSecond ? input.secondApproverUserId : null, id: adjustmentId,
        });
        if (!r.ok) return r;
        await ctx.recordAudit({ action: 'create', objectType: 'pay_adjustment', objectId: r.value.adjustmentId, subjectPractitionerId: input.practitionerId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        return ok({ ...r.value, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
