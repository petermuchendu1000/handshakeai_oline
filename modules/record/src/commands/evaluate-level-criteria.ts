/**
 * record.EvaluateLevelCriteria (job `record.evaluate_level_criteria`, 19 §4.7): for each practitioner and field below
 * the top level, the next level's published criteria are evaluated from the owners' queries and written to
 * level_progress with "what would meet it" (E-38). Automatic levels promote when all criteria are met and no
 * `account` restriction is active. A source query that does not answer keeps the last values and promotes nobody.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { evaluateCriteria, nextLevel } from '../domain/levels';
import { findPublishedCriteria, listEvaluationTargets, upsertProgress } from '../infra/levels';
import { collectCriteriaValues, parseCriteria } from './_ops/levels';
import { promoteAutomatically } from './_ops/promote';
import { isAnySystem } from './_support';

export const EVALUATE_LEVEL_CRITERIA_JOB = 'record.evaluate_level_criteria';

export const EvaluateLevelCriteria = defineCommand({
  name: 'record.EvaluateLevelCriteria',
  input: z.object({ practitionerId: z.uuid().optional(), fieldId: z.uuid().optional(), batchSize: z.number().int().min(1).max(1000).default(500) }),
  output: z.object({ evaluated: z.number().int(), promoted: z.number().int(), skipped: z.number().int() }),
  consequential: false,
  errors: ['RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: (actor) => isSystem(actor, EVALUATE_LEVEL_CRITERIA_JOB) || isAnySystem(actor),
  handler: async (ctx, input) => {
    const targets = await listEvaluationTargets(ctx.tx, input.practitionerId ?? null, input.fieldId ?? null, input.batchSize);
    let evaluated = 0;
    let promoted = 0;
    let skipped = 0;
    for (const t of targets) {
      const next = nextLevel(t.level_code);
      if (!next) continue;
      const criteriaRow = await findPublishedCriteria(ctx.tx, next);
      const criteria = criteriaRow ? parseCriteria(criteriaRow.criteria) : null;
      if (!criteriaRow || !criteria) {
        skipped += 1;
        continue;
      }
      const { values, failed } = await collectCriteriaValues(ctx, t.practitioner_id, t.field_id, criteria, t.since);
      if (failed.length > 0) {
        skipped += 1;
        continue;
      }
      const result = evaluateCriteria(criteria, values);
      await ctx.asWriter('record', (w) =>
        upsertProgress(w, { practitionerId: t.practitioner_id, fieldId: t.field_id, target: next, criteriaVersionId: criteriaRow.id, results: result.results as unknown[], allMet: result.allMet }),
      );
      evaluated += 1;
      if (criteriaRow.decision_mode === 'automatic' && result.allMet) {
        const p = await promoteAutomatically(ctx, t.practitioner_id, t.field_id, criteriaRow.id);
        if (!p.ok) return p;
        if (p.value.promoted) promoted += 1;
      }
    }
    return ok({ evaluated, promoted, skipped });
  },
});
