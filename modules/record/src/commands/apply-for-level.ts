/**
 * record.ApplyForLevel (19 §3.5, §4.8; E-38, D-57): the practitioner applies for the next level when every criterion
 * except calibration is met, the level is application-based, no application is open and no `account` restriction is
 * active. Criteria are re-evaluated now and snapshotted. A level that requires calibration moves to
 * `calibration_pending` in the same transaction and emits `record.promotion.submitted` with `requires_calibration`
 * (16 starts the paid round, R-058).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { evaluateCriteria, LEVEL_CODES, metExceptCalibration, nextLevel } from '../domain/levels';
import { findCurrentLevel, findPublishedCriteria, insertApplication, listApplications } from '../infra/levels';
import { emitSubmitted } from './_ops/applications';
import { newId } from './_ops/entries';
import { collectCriteriaValues, hasAccountRestriction, parseCriteria } from './_ops/levels';
import { fail, isPractitioner, ownPractitionerId } from './_support';

export const ApplyForLevel = defineCommand({
  name: 'record.ApplyForLevel',
  input: z.object({ fieldId: z.uuid(), targetLevelCode: z.enum(LEVEL_CODES) }),
  output: z.object({ applicationId: z.uuid(), status: z.enum(['submitted', 'calibration_pending']) }),
  consequential: false,
  errors: ['RECORD.CRITERIA_NOT_MET', 'RECORD.APPLICATION_OPEN', 'RECORD.NOT_NEXT_LEVEL', 'RECORD.NOT_APPLICATION_LEVEL', 'RECORD.ACCOUNT_RESTRICTED'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    const current = await findCurrentLevel(ctx.tx, practitionerId, input.fieldId);
    if (!current || nextLevel(current.level_code) !== input.targetLevelCode) return fail(RECORD_ERRORS.notNextLevel);
    const criteriaRow = await findPublishedCriteria(ctx.tx, input.targetLevelCode);
    if (!criteriaRow || criteriaRow.decision_mode !== 'application') return fail(RECORD_ERRORS.notApplicationLevel);
    const criteria = parseCriteria(criteriaRow.criteria);
    if (!criteria) return fail(RECORD_ERRORS.criteriaSourceUnknown);
    const open = (await listApplications(ctx.tx, { practitionerId, open: true })).some((a) => a.field_id === input.fieldId && a.target_level_code === input.targetLevelCode);
    if (open) return fail(RECORD_ERRORS.applicationOpen);
    const restricted = await hasAccountRestriction(ctx, practitionerId);
    if (!restricted.ok) return restricted;
    if (restricted.value) return fail(RECORD_ERRORS.accountRestricted);
    const { values, failed } = await collectCriteriaValues(ctx, practitionerId, input.fieldId, criteria, current.since);
    if (failed.length > 0) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { sources: failed.join(',') } });
    const evaluated = evaluateCriteria(criteria, values);
    if (!metExceptCalibration(evaluated.results)) return fail({ ...RECORD_ERRORS.criteriaNotMet, details: { unmet: evaluated.results.filter((r) => !r.met).map((r) => r.key).join(',') } });
    const status = criteriaRow.requires_calibration ? 'calibration_pending' : 'submitted';
    return ctx.asWriter('record', async (w) => {
      const app = await insertApplication(w, {
        id: newId(ctx),
        practitionerId,
        fieldId: input.fieldId,
        target: input.targetLevelCode,
        criteriaVersionId: criteriaRow.id,
        snapshot: evaluated.results as unknown[],
        status,
      });
      const emitted = await emitSubmitted(ctx, app, criteriaRow.requires_calibration, criteriaRow.requires_calibration ? 1 : 0);
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id, status });
    });
  },
});
