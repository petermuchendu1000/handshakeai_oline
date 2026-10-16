/**
 * quality.SetRefereeStatus (16 §5.1, §3.5, §4.12; A-12): a QA lead's human decision citing ≥ 1 calibration flag (or a
 * self-request) sets `calibration_required` (pauses new assignments, ends none, lowers no level; C4, C18) or
 * reinstates `active`. DR `REFEREE/calibration_required` or `REFEREE/reinstate`; `quality.referee.status_changed`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityRefereeStatusChanged } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isQaLead, staffCan } from '../infra/access';
import { endAssignmentsOfQualification, flagIdsBelongTo, qualificationById, setQualificationStatus } from '../infra/referees';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';

export const SetRefereeStatus = defineCommand({
  name: 'quality.SetRefereeStatus',
  input: z.object({ qualificationId: z.uuid(), status: z.enum(['calibration_required', 'active']), flagIds: z.array(z.uuid()).max(20).default([]), reasoning: z.string().trim().min(40).max(5000), reasonCode: z.string().default('calibration_flag') }),
  output: z.object({ qualificationId: z.uuid(), status: z.string(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'REFEREE',
  commitments: ['C10', 'C18'],
  errors: ['QUALITY.FLAG_REQUIRED'],
  authorize: isQaLead,
  handler: async (ctx, input) => {
    const found = await ctx.asWriter('quality', (w) => qualificationById(w, input.qualificationId));
    if (!found) return qfail('notFound');
    if (!(await staffCan(ctx.tx, 'quality:decide', null, found.fieldId))) return qfail('notFound');
    return ctx.asWriter('quality', async (w) => {
      if (input.status === 'calibration_required' && !(await flagIdsBelongTo(w, found.id, input.flagIds))) return qfail('flagRequired');
      const from = input.status === 'calibration_required' ? ['active'] : ['calibration_required'];
      if (!from.includes(found.status)) return qfail('invalidTransition');
      const action = input.status === 'calibration_required' ? 'REFEREE/calibration_required' : 'REFEREE/reinstate';
      const dr = await ctx.recordDecision({ action, reasonCode: reasonIn(action, input.reasonCode), reasoning: input.reasoning, subject: { type: 'referee_qualification', id: tid('rfq', found.id) }, subjectPractitionerId: found.practitionerId, actorFieldId: found.fieldId, commitments: ['C10', 'C18'], facts: { flag_ids: input.flagIds.join(',') } });
      if (!dr.ok) return dr;
      const drId = plain(dr.value.decisionRecordId);
      return guarded(w, async (sql) => {
        if (!(await setQualificationStatus(sql, found.id, from, input.status, { decisionRecordId: drId }))) return qfail('invalidTransition');
        if (input.status === 'calibration_required') await endAssignmentsOfQualification(sql, found.id, 'calibration_required', ctx.now);
        const e = await ctx.emit(QualityRefereeStatusChanged, { qualification_id: tid('rfq', found.id), from: found.status, to: input.status, decision_record_id: tid('dcr', drId) }, { aggregateId: found.id, subjectPractitionerId: found.practitionerId });
        if (!e.ok) return e;
        return ok({ qualificationId: found.id, status: input.status, decisionRecordId: drId });
      });
    });
  },
});
