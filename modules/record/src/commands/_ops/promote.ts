/** Automatic promotion (19 §4.7 item 3): favourable system action, DR `LEVEL/promote_auto` naming the criteria version. */
import { fail, ok, type CommandContext, type Result, toUuid } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { evaluateCriteria, nextLevel, type LevelCode } from '../../domain/levels';
import { holderName } from '../../infra/issue-code';
import { findCriteria, findCurrentLevel } from '../../infra/levels';
import { decide } from './decisions';
import { collectCriteriaValues, criteriaSummary, fieldLabelOf, hasAccountRestriction, parseCriteria, writeLevelChange } from './levels';

export type PromoteOutcome = { promoted: true; levelAssignmentId: string; to: LevelCode } | { promoted: false; reason: 'deferred_restriction' | 'not_met' | 'source_unavailable' };

export async function promoteAutomatically(ctx: CommandContext, practitionerId: string, fieldId: string, criteriaVersionId: string): Promise<Result<PromoteOutcome>> {
  const criteriaRow = await findCriteria(ctx.tx, criteriaVersionId);
  if (!criteriaRow || criteriaRow.status !== 'published') return fail(RECORD_ERRORS.notFound);
  if (criteriaRow.decision_mode !== 'automatic') return fail(RECORD_ERRORS.notAutomaticLevel);
  const current = await findCurrentLevel(ctx.tx, practitionerId, fieldId);
  if (!current || nextLevel(current.level_code) !== criteriaRow.level_code) return fail(RECORD_ERRORS.notNextLevel);
  const criteria = parseCriteria(criteriaRow.criteria);
  if (!criteria) return fail(RECORD_ERRORS.criteriaSourceUnknown);
  const { values, failed } = await collectCriteriaValues(ctx, practitionerId, fieldId, criteria, current.since);
  if (failed.length > 0) return ok({ promoted: false, reason: 'source_unavailable' });
  const evaluated = evaluateCriteria(criteria, values);
  if (!evaluated.allMet) return ok({ promoted: false, reason: 'not_met' });
  const restricted = await hasAccountRestriction(ctx, practitionerId);
  if (!restricted.ok) return restricted;
  if (restricted.value) return ok({ promoted: false, reason: 'deferred_restriction' });
  const name = await holderName(ctx, practitionerId);
  const fieldLabel = await fieldLabelOf(ctx, fieldId);
  const to = criteriaRow.level_code;
  return ctx.asWriter('record', async (w) => {
    const dr = await decide(ctx, {
      action: 'LEVEL/promote_auto',
      reasonCode: 'LEVEL/criteria_met',
      reasoning: `Every published criterion for ${to.replace(/_/g, ' ')} is met (criteria version ${criteriaRow.version_no}); the level is automatic.`,
      subject: { type: 'level_change', id: current.level_assignment_id },
      subjectPractitionerId: practitionerId,
      commitments: ['C18'],
      proposedByRule: criteriaRow.id,
      facts: { criteria_version_id: criteriaRow.id },
    });
    if (!dr.ok) return dr;
    const a = await writeLevelChange(ctx, w, {
      practitionerId,
      fieldId,
      from: current.level_code,
      to,
      direction: 'promotion',
      source: 'criteria_automatic',
      criteriaVersionId: criteriaRow.id,
      applicationId: null,
      drId: toUuid(dr.value.decisionRecordId),
      authorisedByDrId: null,
      remedyId: null,
      criteriaSummary: criteriaSummary(evaluated.results),
      holderName: name,
      fieldLabel,
    });
    if (!a.ok) return a;
    return ok({ promoted: true as const, levelAssignmentId: a.value.id, to });
  });
}
