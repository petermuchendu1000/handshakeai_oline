/**
 * quality.ReviseCalibrationResult (16 §5.1, §3.8; system after a reference correction, dispute or retirement): a
 * new result version (excluded or re-scored); the round's outcome may only improve (Q-INV-9) and the E-22 banner
 * says the reference was corrected.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { goldItemById, insertResult, latestResults, roundById } from '../infra/gold';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { recountRound } from './calibration-core';

export const ReviseCalibrationResult = defineCommand({
  name: 'quality.ReviseCalibrationResult',
  input: z.object({ roundId: z.uuid(), goldItemId: z.uuid() }),
  output: z.object({ resultId: z.uuid().nullable(), outcome: z.string().nullable() }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const round = await roundById(w, input.roundId, true);
      const item = await goldItemById(w, input.goldItemId);
      if (!round || !item) return qfail('notFound');
      const current = (await latestResults(w, round.id)).find((r) => r.goldItemId === item.id);
      if (!current) return ok({ resultId: null, outcome: round.outcome });
      const status = item.status === 'retired' ? 'excluded_retired' : item.status === 'disputed' ? 'excluded_disputed' : current.status === 'excluded_problem_report' ? 'excluded_problem_report' : 'scored';
      let isMatch = current.isMatch;
      if (status === 'scored' && item.referenceValues) {
        const units = current.unitResults as Record<string, { given: string | number | null; reference: string | number; match: boolean }>;
        isMatch = Object.entries(item.referenceValues).every(([k, v]) => units[k]?.given !== null && units[k]?.given !== undefined && String(units[k]?.given) === String(v));
      }
      if (status === current.status && isMatch === current.isMatch) return ok({ resultId: current.id, outcome: round.outcome });
      return guarded(w, async (sql) => {
        const id = await insertResult(sql, { labOrgId: round.labOrgId, roundId: round.id, goldItemId: item.id, briefId: current.briefId, submissionId: current.submissionId, unitResults: current.unitResults, isMatch: status === 'scored' && isMatch, decidingClauseId: current.decidingClauseId, status, supersedesId: current.id, resultVersion: current.resultVersion + 1 });
        const r = await recountRound(ctx, sql, w, round);
        if (!r.ok) return r;
        return ok({ resultId: id, outcome: r.value.outcome });
      });
    }),
});
