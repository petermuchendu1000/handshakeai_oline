/**
 * pay.SupersedePayLine (17 §3.1 guard S, §4.11, §5.1): system (time correction, notice change) or a finance preparer
 * (staff correction with a DR `PAY-ADJ/supersede`). A decrease is allowed only as the practitioner's own correction or
 * with a fraud-finding DR; otherwise `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING` (C5). Both rows stay forever.
 * [decided in build] declared non-consequential because the system path (the practitioner's own correction) records
 * no staff decision; the staff path records its DR in the same transaction, which the database requires.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinancePreparer, isPayJobOrConsumer } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { getLine } from '../infra/lines';
import { guarded, payFail, practitionerOfUser } from './_shared';
import { supersedeLine } from './_supersede';

const uuid = z.uuid();

export const SupersedePayLine = defineCommand({
  name: 'pay.SupersedePayLine',
  input: z.object({
    lineId: uuid,
    newCreditedSeconds: z.number().int().nonnegative().optional(),
    newAmountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/).optional(),
    reason: z.enum(['time_correction', 'staff_correction', 'notice_change']),
    practitionerOwnCorrection: z.boolean().default(false),
    fraudFindingId: uuid.nullable().default(null),
    reasoning: z.string().min(1).max(2000).optional(),
    causeKey: z.string().min(1).max(120),
  }),
  output: z.object({ replacementLineId: uuid, amountMinor: z.string() }),
  consequential: false,
  errors: [PAY_ERRORS.lineNotSupersedable.code, PAY_ERRORS.negativeAdjustmentRequiresFraudFinding.code],
  authorize: (actor) => isPayJobOrConsumer(actor) || isFinancePreparer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const line = await getLine(ctx.tx, input.lineId);
      if (!line) return payFail('notFound');
      const isStaff = ctx.actor.kind === 'staff';
      if (isStaff && (await practitionerOfUser(ctx.tx, ctx.actor.userId)) === line.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      if (isStaff && input.practitionerOwnCorrection) return payFail('validation', { reason: 'staff_cannot_claim_practitioner_correction' });
      return ctx.asWriter('pay', async (w) => {
        let drId: string | null = null;
        if (isStaff || input.fraudFindingId !== null) {
          // The recorded commitments must cover the union of the action's and the reason code's defaults
          // (`standing.record_decision`): PAY-ADJ/supersede carries C1 and C5, and PAY-ADJ/notice_change adds C2.
          const noticeChange = input.reason === 'notice_change';
          const dr = await ctx.recordDecision({
            action: 'PAY-ADJ/supersede', reasonCode: noticeChange ? 'PAY-ADJ/notice_change' : 'PAY-ADJ/staff_correction',
            reasoning: input.reasoning ?? 'Pay line corrected by reversal and replacement (17 §4.11).', subject: { type: 'pay_line', id: line.id },
            subjectPractitionerId: line.practitionerId, commitments: noticeChange ? ['C1', 'C2', 'C5'] : ['C1', 'C5'],
          });
          if (!dr.ok) return dr;
          drId = toUuid(dr.value.decisionRecordId);
        }
        const r = await supersedeLine(ctx, w, line, {
          ...(input.newCreditedSeconds !== undefined ? { newCreditedSeconds: input.newCreditedSeconds } : {}),
          ...(input.newAmountMinor !== undefined ? { newAmountMinor: BigInt(input.newAmountMinor) } : {}),
          practitionerOwnCorrection: input.practitionerOwnCorrection, fraudFindingId: input.fraudFindingId, decisionRecordId: drId,
          causeKey: input.causeKey, explanationCode: input.reason === 'time_correction' ? 'edited_time' : input.reason,
        });
        if (!r.ok) return r;
        if (isStaff) await ctx.recordAudit({ action: 'edit', objectType: 'pay_line', objectId: line.id, details: { change: 'superseded', replacement: r.value.replacementLineId } });
        return ok({ replacementLineId: r.value.replacementLineId, amountMinor: r.value.amountMinor.toString() });
      });
    }),
});
