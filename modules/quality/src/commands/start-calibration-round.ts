/**
 * quality.StartCalibrationRound (16 §5.1, §3.8, §4.6; E-20, E-22, A-12): a paid round of `calibration_round_size`
 * unseen active items from the bound gold set version, ordered by the `calib|<round>|<item>` draw. System on
 * `work.training.completed` (R-099) and `record.promotion.submitted` (R-058); the practitioner ("Start another
 * round") or a QA lead. `quality.calibration_round.issued` → 15 issues the paid briefs.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { QualityCalibrationRoundIssued } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { selectCalibrationItems } from '../domain/calibration';
import { drawHex } from '../domain/sampling';
import { isPractitioner, isQaLead, staffCan } from '../infra/access';
import { activePolicy } from '../infra/assessments';
import { insertRound, openRoundsWhere, publishedVersionFor, unseenActiveItems } from '../infra/gold';
import { guarded } from '../infra/sql';
import { qualityPorts } from '../runtime';
import { params, qfail, tid } from './common';

export const StartCalibrationRound = defineCommand({
  name: 'quality.StartCalibrationRound',
  input: z.object({
    practitionerId: z.uuid(),
    fieldId: z.uuid(),
    engagementId: z.uuid().nullable().default(null),
    labOrgId: z.uuid().nullable().default(null),
    standardVersionId: z.uuid().nullable().default(null),
    purpose: z.enum(['practitioner_onboarding', 'practitioner_recalibration', 'referee_calibration']),
  }),
  output: z.object({ roundId: z.uuid(), roundNo: z.number().int(), goldItemIds: z.array(z.uuid()), existing: z.boolean() }),
  consequential: false,
  errors: ['QUALITY.GOLD_SET_EXHAUSTED'],
  authorize: (a) => isSystem(a) || isPractitioner(a) || isQaLead(a),
  handler: async (ctx, input) => {
    if (isPractitioner(ctx.actor) && ctx.actor.practitionerId !== input.practitionerId) return qfail('notFound');
    if (isQaLead(ctx.actor) && !(await staffCan(ctx.tx, 'quality:decide', input.labOrgId, input.fieldId))) return qfail('notFound');
    return ctx.asWriter('quality', async (w) => {
      const open = await openRoundsWhere(w, input.practitionerId, input.engagementId);
      const same = open.find((r) => r.purpose === input.purpose && r.fieldId === input.fieldId);
      if (same) return ok({ roundId: same.id, roundNo: same.roundNo, goldItemIds: [], existing: true });
      const version = await publishedVersionFor(w, input.fieldId, input.purpose === 'referee_calibration' ? 'referee_calibration' : 'calibration', input.labOrgId, input.standardVersionId);
      if (!version) return qfail('goldSetExhausted', { reason: 'no_published_set' });
      const policy = input.engagementId ? await activePolicy(w, input.engagementId) : null;
      const d = await params(ctx, ['quality.default_calibration_round_size', 'quality.default_calibration_threshold_count'] as const);
      if (!d.ok) return d;
      const size = policy?.calibrationRoundSize ?? d.value['quality.default_calibration_round_size'];
      const threshold = policy?.calibrationThresholdCount ?? d.value['quality.default_calibration_threshold_count'];
      const keys = qualityPorts().samplingKeys;
      const version_ = keys.currentVersion();
      if (version_ === null) return qfail('samplingKeyMissing');
      const unseen = await unseenActiveItems(w, version.id, input.practitionerId);
      return guarded(w, async (sql) => {
        const round = await insertRound(sql, { labOrgId: version.labOrgId, engagementId: input.engagementId, purpose: input.purpose, practitionerId: input.practitionerId, fieldId: input.fieldId, goldSetVersionId: version.id, itemCount: size, thresholdCount: threshold });
        const picked = selectCalibrationItems(unseen.map((i) => ({ goldItemId: i.id, draw: drawHex(keys, version_, 'calib', `${round.id}|${i.id}`) as string })), size);
        if (!picked) return qfail('goldSetExhausted', { available: unseen.length, needed: size });
        const e = await ctx.emit(QualityCalibrationRoundIssued, { round_id: tid('clr', round.id), practitioner_id: tid('prc', input.practitionerId), engagement_id: tid('eng', input.engagementId), purpose: input.purpose, gold_item_ids: picked.map((id) => tid('gld', id)) }, { aggregateId: round.id, tenantId: version.labOrgId, subjectPractitionerId: input.practitionerId });
        if (!e.ok) return e;
        return ok({ roundId: round.id, roundNo: round.roundNo, goldItemIds: picked, existing: false });
      });
    });
  },
});
