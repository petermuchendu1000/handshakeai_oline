/**
 * quality.RecordCalibrationResult (16 §5.1, §3.8, §4.6; system on `work.brief.submitted` with purpose calibration):
 * compares the first revision with the reference on every primary unit; disputed or retired items and
 * problem-reported briefs are excluded; the round completes when every brief is scored or excluded.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import type { BriefType } from '../domain/agreement';
import { scoreBrief, type ReferenceUnit } from '../domain/calibration';
import { primaryUnits, ratingUnits, unitMap, verdictAnswersV1 } from '../domain/verdict';
import { insertResult, latestResults, roundById } from '../infra/gold';
import { guarded, q } from '../infra/sql';
import { param, qfail } from './common';
import { recountRound } from './calibration-core';

export const RecordCalibrationResult = defineCommand({
  name: 'quality.RecordCalibrationResult',
  input: z.object({
    calibrationRoundId: z.uuid(),
    submissionId: z.uuid(),
    briefId: z.uuid(),
    itemId: z.uuid(),
    briefType: z.enum(['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code']),
    revisionNo: z.number().int().min(1),
    answers: z.record(z.string(), z.unknown()).nullable(),
    problemReported: z.boolean().default(false),
  }),
  output: z.object({ resultId: z.uuid().nullable(), isMatch: z.boolean(), roundCompleted: z.boolean(), outcome: z.string().nullable() }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      if (input.revisionNo !== 1) return ok({ resultId: null, isMatch: false, roundCompleted: false, outcome: null });
      const round = await roundById(w, input.calibrationRoundId, true);
      if (!round || round.status === 'cancelled') return qfail('notFound');
      const items = await q(w)<{ id: string; status: string; reference_values: Record<string, string | number> | null }[]>`
        select id, status, reference_values from quality.gold_items where gold_set_version_id = ${round.goldSetVersionId} and item_id = ${input.itemId}`;
      const gold = items[0];
      if (!gold) return qfail('notFound', { reason: 'not_a_round_item' });
      const existing = (await latestResults(w, round.id)).find((r) => r.goldItemId === gold.id);
      if (existing) return ok({ resultId: existing.id, isMatch: existing.isMatch, roundCompleted: round.status === 'completed', outcome: round.outcome });
      const tolerance = await param(ctx, 'quality.calibration_ordinal_tolerance_steps');
      if (!tolerance.ok) return tolerance;
      const parsed = verdictAnswersV1.safeParse(input.answers ?? {});
      const given = parsed.success ? primaryUnits(input.briefType as BriefType, ratingUnits(input.briefType as BriefType, parsed.data)) : [];
      const refs: ReferenceUnit[] = Object.entries(gold.reference_values ?? {}).map(([unitKey, value]) => {
        const g = given.find((u) => u.unitKey === unitKey);
        return { unitKey, value, scaleKind: g?.scaleKind ?? (typeof value === 'number' ? 'ordinal' : 'nominal'), scaleKey: g?.scaleKey ?? '', clauseId: g?.clauseId ?? null };
      });
      const score = scoreBrief(unitMap(given), refs, tolerance.value);
      const status = input.problemReported ? 'excluded_problem_report' : gold.status === 'disputed' ? 'excluded_disputed' : gold.status === 'retired' ? 'excluded_retired' : 'scored';
      return guarded(w, async (sql) => {
        const id = await insertResult(sql, { labOrgId: round.labOrgId, roundId: round.id, goldItemId: gold.id, briefId: input.briefId, submissionId: input.submissionId, unitResults: score.unitResults as Record<string, unknown>, isMatch: status === 'scored' && score.isMatch, decidingClauseId: score.decidingClauseId, status, supersedesId: null, resultVersion: 1 });
        const fresh = await roundById(w, round.id, true);
        const r = await recountRound(ctx, sql, w, fresh ?? round);
        if (!r.ok) return r;
        return ok({ resultId: id, isMatch: status === 'scored' && score.isMatch, roundCompleted: r.value.completed, outcome: r.value.outcome });
      });
    }),
});
