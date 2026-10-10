/**
 * record.ApplyLevelChangeFromAppeal (19 §3.11, §4.10; X13, C4, C18; REC-8 `record.level_lowered_only_via_appeal_effect`):
 * the ONLY path that lowers a level, and the path that restores one or overturns a declined promotion. It runs only
 * from 18's events with the published appeal-decision DR, verified through `standing.GetDecisionRecord`. Idempotent
 * on `remedy_id`; `record.level.changed` carries it so 18 marks the remedy fulfilled.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { classifyLevelChange, LEVEL_CODES } from '../domain/levels';
import { holderName } from '../infra/issue-code';
import { findAssignmentByRemedy, findCurrentLevel } from '../infra/levels';
import { validateAppealDecision } from './_ops/appeals';
import { decide } from './_ops/decisions';
import { fieldLabelOf, writeLevelChange } from './_ops/levels';
import { fail, isAnySystem } from './_support';

export const ApplyLevelChangeFromAppeal = defineCommand({
  name: 'record.ApplyLevelChangeFromAppeal',
  input: z.object({
    remedyId: z.uuid(),
    appealDecisionDrId: z.uuid(),
    practitionerId: z.uuid(),
    fieldId: z.uuid(),
    levelCode: z.enum(LEVEL_CODES),
    effectType: z.enum(['restore_level', 'level_change']),
  }),
  output: z.object({ levelAssignmentId: z.uuid(), direction: z.string(), alreadyApplied: z.boolean() }),
  // Every applied change records DR `LEVEL/apply_from_appeal`; a remedy retry of an applied change records none, so
  // the kernel's per-call DR rule is not used here [decided in build].
  consequential: false,
  commitments: ['C4', 'C18'],
  errors: ['RECORD.AUTHORISING_DR_INVALID', 'RECORD.LEVEL_DOWNWARD_REQUIRES_APPEAL_EFFECT', 'RECORD.REMEDY_PARAMS_MISMATCH'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const done = await findAssignmentByRemedy(ctx.tx, input.remedyId);
    const valid = await validateAppealDecision(ctx, input.appealDecisionDrId, input.practitionerId);
    if (!valid.ok) return valid;
    // Re-delivery (standing.remedy.retry_requested): the change exists, nothing new is decided.
    if (done) return ok({ levelAssignmentId: done.id, direction: done.direction, alreadyApplied: true });
    const current = await findCurrentLevel(ctx.tx, input.practitionerId, input.fieldId);
    if (!current) return fail(RECORD_ERRORS.remedyParamsMismatch);
    const change = classifyLevelChange(current.level_code, input.levelCode, 'appeal_decision');
    if (!change.ok) return fail({ ...RECORD_ERRORS.remedyParamsMismatch, details: { reason: change.reason } });
    if (change.direction === 'demotion' && input.effectType !== 'level_change') return fail(RECORD_ERRORS.levelDownwardRequiresAppealEffect);
    const name = await holderName(ctx, input.practitionerId);
    const fieldLabel = await fieldLabelOf(ctx, input.fieldId);
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEVEL/apply_from_appeal',
        reasonCode: 'LEVEL/appeal_decision',
        reasoning: `Level changed from ${current.level_code.replace(/_/g, ' ')} to ${input.levelCode.replace(/_/g, ' ')} as the published appeal decision orders.`,
        subject: { type: 'level_change', id: current.level_assignment_id },
        subjectPractitionerId: input.practitionerId,
        authorisedByDrId: input.appealDecisionDrId,
        commitments: ['C4', 'C18'],
        facts: { remedy_id: input.remedyId },
      });
      if (!dr.ok) return dr;
      const a = await writeLevelChange(ctx, w, {
        practitionerId: input.practitionerId,
        fieldId: input.fieldId,
        from: current.level_code,
        to: input.levelCode,
        direction: change.direction,
        source: 'appeal_decision',
        criteriaVersionId: null,
        applicationId: null,
        drId: toUuid(dr.value.decisionRecordId),
        authorisedByDrId: input.appealDecisionDrId,
        remedyId: input.remedyId,
        criteriaSummary: [],
        holderName: name,
        fieldLabel,
      });
      if (!a.ok) return a;
      return ok({ levelAssignmentId: a.value.id, direction: change.direction, alreadyApplied: false });
    });
  },
});
