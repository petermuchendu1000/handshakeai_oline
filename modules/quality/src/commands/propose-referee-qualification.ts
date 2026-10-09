/**
 * quality.ProposeRefereeQualification (16 §5.1, §3.5, §4.12; A-12; system on `record.level.changed`, or QA lead):
 * a `proposed` qualification when the practitioner's level is Referee or above (C18). A completed
 * `referee_calibration` round within `quality.referee_calibration_valid_days` is accepted as the basis (35 R-057);
 * otherwise a paid Referee calibration round is needed (StartCalibrationRound).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isQaLead, staffCan } from '../infra/access';
import { insertQualification, liveQualification } from '../infra/referees';
import { guarded, q } from '../infra/sql';
import { callUpstream, RecordGetLevel } from '../infra/upstream';
import { qfail } from './common';

export const REFEREE_LEVELS = ['referee', 'standards_author', 'panel_lead'] as const;

export const ProposeRefereeQualification = defineCommand({
  name: 'quality.ProposeRefereeQualification',
  input: z.object({ practitionerId: z.uuid(), fieldId: z.uuid(), credentialIds: z.array(z.uuid()).max(20).default([]) }),
  output: z.object({ qualificationId: z.uuid(), existing: z.boolean(), calibrationRoundId: z.uuid().nullable() }),
  consequential: false,
  errors: ['QUALITY.LEVEL_TOO_LOW'],
  authorize: (actor) => isSystem(actor) || isQaLead(actor),
  handler: async (ctx, input) => {
    if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'quality:decide', null, input.fieldId))) return qfail('notFound');
    const level = await callUpstream(ctx.query, ctx.tx, RecordGetLevel, { practitionerId: input.practitionerId, fieldId: input.fieldId });
    if (!level.ok) return level;
    if (!level.value.level || !(REFEREE_LEVELS as readonly string[]).includes(level.value.level)) return qfail('levelTooLow');
    return ctx.asWriter('quality', async (w) => {
      const live = await liveQualification(w, input.practitionerId, input.fieldId);
      if (live) return ok({ qualificationId: live.id, existing: true, calibrationRoundId: live.lastCalibrationRoundId });
      const valid = await ctx.getParameter<number>('quality.referee_calibration_valid_days', ctx.now);
      let roundId: string | null = null;
      if (valid.ok && typeof valid.value.value === 'number') {
        const rows = await q(w)<{ id: string }[]>`
          select id from quality.calibration_rounds where practitioner_id = ${input.practitionerId} and field_id = ${input.fieldId}
             and purpose = 'referee_calibration' and status = 'completed' and outcome = 'calibrated'
             and completed_at >= ${ctx.now}::timestamptz - make_interval(days => ${valid.value.value}) order by completed_at desc limit 1`;
        roundId = rows[0]?.id ?? null;
      }
      return guarded(w, async (sql) => {
        const id = await insertQualification(sql, { practitionerId: input.practitionerId, fieldId: input.fieldId, levelSource: level.value.level as string, basis: { credential_ids: input.credentialIds, calibration_round_id: roundId, criteria_version: 'RF-1' } });
        return ok({ qualificationId: id, existing: false, calibrationRoundId: roundId });
      });
    });
  },
});
