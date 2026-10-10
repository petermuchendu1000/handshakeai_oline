/**
 * pay.CreateHold (17 §3.3, §4.8, §5.1; C5, X4; 35 R-095): a proposal to hold specific lines aside while a named basis
 * is reviewed. Finance (or `ts_lead` on own cases, before `ProposeRestriction`, G8) or the system from an account
 * review with a pay effect. Lines must be the practitioner's, unpaid, not in an approved run and not already held;
 * never "the whole balance". DR `PAY-HOLD/propose`. The database refuses a closed basis (`PAY.HOLD_REQUIRES_CASE`).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canWriteHolds } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { newId, q } from '../infra/db';
import { getLines } from '../infra/lines';
import { guarded, payFail, practitionerOfUser } from './_shared';
import { nilIfSystem } from './_holds';

const uuid = z.uuid();

export const CreateHold = defineCommand({
  name: 'pay.CreateHold',
  input: z.object({
    practitionerId: uuid,
    basisType: z.enum(['account_review', 'ts_case', 'pay_dispute', 'review']),
    basisId: uuid,
    lineIds: z.array(uuid).min(1).max(500),
    reasonCode: z.enum(['open_fraud_investigation', 'disputed_time', 'rail_failure']),
    reasoning: z.string().min(10).max(4000),
  }),
  output: z.object({ holdId: uuid, decisionRecordId: uuid, amountMinor: z.string(), currency: z.string() }),
  consequential: true,
  reasonFamily: 'PAY-HOLD',
  commitments: ['C5'],
  errors: [PAY_ERRORS.holdRequiresCase.code, PAY_ERRORS.lineAlreadyHeld.code, PAY_ERRORS.lineInApprovedRun.code],
  authorize: (actor) => canWriteHolds(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      if (ctx.actor.kind === 'staff' && (await practitionerOfUser(ctx.tx, ctx.actor.userId)) === input.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      const lines = await getLines(ctx.tx, input.lineIds);
      if (lines.length !== new Set(input.lineIds).size) return payFail('notFound', { reason: 'line' });
      for (const l of lines) {
        if (l.practitionerId !== input.practitionerId || l.direction !== 'credit') return payFail('validation', { reason: 'lines_of_practitioner' });
        if (l.status === 'held' || l.holdId !== null) return payFail('lineAlreadyHeld', { line: l.id });
        if (l.status === null || !['submitted', 'accepted', 'released', 'carried_forward'].includes(l.status)) return payFail('lineInApprovedRun', { line: l.id, status: l.status });
      }
      const currencies = new Set(lines.map((l) => l.currency));
      if (currencies.size !== 1) return payFail('validation', { reason: 'one_currency_per_hold' });
      const currency = lines[0]?.currency ?? 'GBP';
      const amount = lines.reduce((s, l) => s + l.amountMinor, 0n);
      const holdId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({
          action: 'PAY-HOLD/propose', reasonCode: `PAY-HOLD/${input.reasonCode}`, reasoning: input.reasoning, subject: { type: 'pay_hold', id: holdId },
          subjectPractitionerId: input.practitionerId, case: { type: input.basisType, id: input.basisId }, commitments: ['C5'],
          facts: { line_count: lines.length, amount_minor: amount.toString(), currency },
        });
        if (!dr.ok) return dr;
        await q(w)`insert into pay.holds (id, practitioner_id, reason_code, basis_type, basis_id, proposed_by, proposed_dr_id, currency)
                   values (${holdId}, ${input.practitionerId}, ${`PAY-HOLD/${input.reasonCode}`}, ${input.basisType}, ${input.basisId}, ${nilIfSystem(ctx.actor.userId)}, ${toUuid(dr.value.decisionRecordId)}, ${currency})`;
        for (const l of lines) await q(w)`insert into pay.hold_lines (hold_id, pay_line_id, amount_minor) values (${holdId}, ${l.id}, ${l.amountMinor.toString()})`;
        await ctx.recordAudit({ action: 'create', objectType: 'pay_hold', objectId: holdId, subjectPractitionerId: input.practitionerId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        return ok({ holdId, decisionRecordId: toUuid(dr.value.decisionRecordId), amountMinor: amount.toString(), currency });
      });
    }),
});
