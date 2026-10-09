/** record.SaveLevelCriteria (19 §3.9): edits a draft criteria version; published versions are immutable (freeze trigger). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findCriteria, updateCriteriaDraft } from '../infra/levels';
import { checkCriteriaDraft, criteriaFields } from './draft-level-criteria';
import { fail, isStaffWith } from './_support';

export const SaveLevelCriteria = defineCommand({
  name: 'record.SaveLevelCriteria',
  input: z.object({ criteriaVersionId: z.uuid(), ...criteriaFields }),
  output: z.object({ criteriaVersionId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.CRITERIA_SOURCE_UNKNOWN', 'RECORD.DECISION_MODE_NOT_ALLOWED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'levels:configure'))) return fail(RECORD_ERRORS.forbidden);
    const row = await findCriteria(ctx.tx, input.criteriaVersionId);
    if (!row) return fail(RECORD_ERRORS.notFound);
    if (row.status !== 'draft') return fail(RECORD_ERRORS.conflict);
    const criteria = checkCriteriaDraft(row.level_code, input);
    if (!criteria.ok) return criteria;
    const saved = await ctx.asWriter('record', (w) =>
      updateCriteriaDraft(w, row.id, {
        decisionMode: input.decisionMode,
        requiresCalibration: input.requiresCalibration,
        criteria: criteria.value,
        deciderRule: input.deciderRule,
        payRateMethodVersionId: input.payRateMethodVersionId,
        payStepKey: input.payStepKey,
      }),
    );
    if (!saved) return fail(RECORD_ERRORS.conflict);
    return ok({ criteriaVersionId: row.id });
  },
});
