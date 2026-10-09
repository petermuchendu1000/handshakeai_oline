/**
 * record.DraftLevelCriteria (19 §3.9; A-12 levels tab): a data_owner (`levels:configure`) drafts a criteria version
 * for a level. Every criterion names a registered source; the decision mode follows D-57; application levels name
 * their decider rule; the pay step is a reference into 17's published method, never an amount (REC-9).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { allowedDecisionMode, DECIDER_RULES, LEVEL_CODES } from '../domain/levels';
import { staffCan } from '../infra/authz';
import { insertCriteriaDraft, nextCriteriaVersion } from '../infra/levels';
import { parseCriteria } from './_ops/levels';
import { fail, isStaffWith } from './_support';

export const criteriaFields = {
  criteria: z.unknown(),
  decisionMode: z.enum(['automatic', 'application']),
  requiresCalibration: z.boolean().default(false),
  deciderRule: z.enum(DECIDER_RULES).nullable().default(null),
  payRateMethodVersionId: z.uuid().nullable().default(null),
  payStepKey: z.string().regex(/^[a-z][a-z0-9_.:-]{0,80}$/).nullable().default(null),
};

export function checkCriteriaDraft(levelCode: (typeof LEVEL_CODES)[number], input: { criteria: unknown; decisionMode: 'automatic' | 'application'; deciderRule: string | null; payRateMethodVersionId: string | null; payStepKey: string | null }) {
  const criteria = parseCriteria(input.criteria);
  if (!criteria) return fail(RECORD_ERRORS.criteriaSourceUnknown);
  const mode = allowedDecisionMode(levelCode);
  if (mode !== null && mode !== input.decisionMode) return fail(RECORD_ERRORS.decisionModeNotAllowed);
  if (input.decisionMode === 'application' && input.deciderRule === null) return fail(RECORD_ERRORS.decisionModeNotAllowed);
  if ((input.payRateMethodVersionId === null) !== (input.payStepKey === null)) return fail(RECORD_ERRORS.payStepMissing);
  return ok(criteria);
}

export const DraftLevelCriteria = defineCommand({
  name: 'record.DraftLevelCriteria',
  input: z.object({ levelCode: z.enum(LEVEL_CODES), ...criteriaFields }),
  output: z.object({ criteriaVersionId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: ['RECORD.CRITERIA_SOURCE_UNKNOWN', 'RECORD.DECISION_MODE_NOT_ALLOWED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'levels:configure'))) return fail(RECORD_ERRORS.forbidden);
    const criteria = checkCriteriaDraft(input.levelCode, input);
    if (!criteria.ok) return criteria;
    return ctx.asWriter('record', async (w) => {
      const row = await insertCriteriaDraft(w, {
        levelCode: input.levelCode,
        versionNo: await nextCriteriaVersion(w, input.levelCode),
        decisionMode: input.decisionMode,
        requiresCalibration: input.requiresCalibration,
        criteria: criteria.value,
        deciderRule: input.deciderRule,
        payRateMethodVersionId: input.payRateMethodVersionId,
        payStepKey: input.payStepKey,
      });
      await ctx.recordAudit({ action: 'create', objectType: 'level_criteria_version', objectId: row.id });
      return ok({ criteriaVersionId: row.id, versionNo: row.version_no });
    });
  },
});
