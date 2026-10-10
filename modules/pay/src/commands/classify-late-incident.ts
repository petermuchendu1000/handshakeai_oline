/**
 * pay.ClassifyLateIncident (17 §4.7 item 1; A-16, E-34): a finance_approver classifies an incident's cause and
 * whether it is compensable. Only `practitioner_details` and a fraud hold with a finding are not compensable, and
 * each such classification is a Decision Record (PAY-RUN/late_classify). A reclassification to compensable lets
 * IssueLateCompensation credit it.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { q } from '../infra/db';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const ClassifyLateIncident = defineCommand({
  name: 'pay.ClassifyLateIncident',
  input: z.object({ incidentId: uuid, compensable: z.boolean(), cause: z.enum(['our_processing', 'funding_shortfall', 'provider_outage', 'rail_delay', 'practitioner_details', 'fraud_hold_with_finding', 'released_hold']), reasoning: z.string().min(10).max(4000) }),
  output: z.object({ incidentId: uuid, decisionRecordId: uuid }),
  consequential: true,
  reasonFamily: 'PAY-RUN',
  commitments: ['C5'],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded<{ incidentId: string; decisionRecordId: string }>(async () => {
      const rows = await q(ctx.tx)<{ id: string; practitioner_id: string; status: string }[]>`select id, practitioner_id, status from pay.late_pay_incidents where id = ${input.incidentId}`;
      const inc = rows[0];
      if (!inc) return payFail('notFound');
      if (inc.status === 'credited') return payFail('transitionInvalid', { status: inc.status });
      if (!input.compensable && input.cause !== 'practitioner_details' && input.cause !== 'fraud_hold_with_finding') return payFail('validation', { reason: 'only_practitioner_details_or_fraud_not_compensable' });
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'PAY-RUN/late_classify', reasonCode: input.compensable ? 'PAY-RUN/late_reclassified' : 'PAY-RUN/late_not_compensable', reasoning: input.reasoning, subject: { type: 'late_pay_incident', id: inc.id }, subjectPractitionerId: inc.practitioner_id, commitments: ['C5'], facts: { compensable: input.compensable, cause: input.cause } });
        if (!dr.ok) return dr;
        if (input.compensable) {
          await q(w)`update pay.late_pay_incidents set cause = ${input.cause} where id = ${inc.id} and compensable`;
        } else {
          await q(w)`update pay.late_pay_incidents set status = 'not_compensable', compensable = false, cause = ${input.cause}, classification_dr_id = ${toUuid(dr.value.decisionRecordId)} where id = ${inc.id} and status = 'open'`;
        }
        await ctx.recordAudit({ action: 'edit', objectType: 'late_pay_incident', objectId: inc.id, subjectPractitionerId: inc.practitioner_id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        return ok({ incidentId: inc.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
