/**
 * quality.QualifyReferee (16 §5.1, §3.5; A-12): a field-qualified QA lead activates a proposed qualification when the
 * level is Referee or above (C18) and a `referee_calibration` round is calibrated. DR `REFEREE/qualify`;
 * `quality.referee.qualified`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityRefereeQualified } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isQaLead, staffCan } from '../infra/access';
import { qualificationById, setQualificationStatus } from '../infra/referees';
import { guarded, q } from '../infra/sql';
import { callUpstream, RecordGetLevel } from '../infra/upstream';
import { plain, qfail, tid } from './common';
import { REFEREE_LEVELS } from './propose-referee-qualification';

export const QualifyReferee = defineCommand({
  name: 'quality.QualifyReferee',
  input: z.object({ qualificationId: z.uuid(), reasoning: z.string().trim().min(40).max(5000), reasonCode: z.string().default('qualified') }),
  output: z.object({ qualificationId: z.uuid(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'REFEREE',
  commitments: ['C10', 'C18'],
  errors: ['QUALITY.NOT_CALIBRATED', 'QUALITY.LEVEL_TOO_LOW'],
  authorize: isQaLead,
  handler: async (ctx, input) => {
    const found = await ctx.asWriter('quality', (w) => qualificationById(w, input.qualificationId));
    if (!found || found.status !== 'proposed') return qfail('notFound');
    if (!(await staffCan(ctx.tx, 'quality:decide', null, found.fieldId))) return qfail('notFound');
    const level = await callUpstream(ctx.query, ctx.tx, RecordGetLevel, { practitionerId: found.practitionerId, fieldId: found.fieldId });
    if (!level.ok) return level;
    if (!level.value.level || !(REFEREE_LEVELS as readonly string[]).includes(level.value.level)) return qfail('levelTooLow');
    return ctx.asWriter('quality', async (w) => {
      const rounds = await q(w)<{ id: string; completed_at: Date }[]>`
        select id, completed_at from quality.calibration_rounds where practitioner_id = ${found.practitionerId} and field_id = ${found.fieldId}
           and purpose = 'referee_calibration' and status = 'completed' and outcome = 'calibrated' order by completed_at desc limit 1`;
      const round = rounds[0];
      if (!round) return qfail('notCalibrated');
      const dr = await ctx.recordDecision({ action: 'REFEREE/qualify', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'referee_qualification', id: tid('rfq', found.id) }, subjectPractitionerId: found.practitionerId, actorFieldId: found.fieldId, commitments: ['C10', 'C18'] });
      if (!dr.ok) return dr;
      return guarded(w, async (sql) => {
        if (!(await setQualificationStatus(sql, found.id, ['proposed'], 'active', { decisionRecordId: plain(dr.value.decisionRecordId), qualifiedAt: ctx.now, lastCalibratedAt: round.completed_at.toISOString(), lastCalibrationRoundId: round.id }))) return qfail('invalidTransition');
        const e = await ctx.emit(QualityRefereeQualified, { qualification_id: tid('rfq', found.id), practitioner_id: tid('prc', found.practitionerId), field_id: tid('fld', found.fieldId) }, { aggregateId: found.id, subjectPractitionerId: found.practitionerId });
        if (!e.ok) return e;
        return ok({ qualificationId: found.id, decisionRecordId: plain(dr.value.decisionRecordId) });
      });
    });
  },
});
