/**
 * `GetCalibrationResults` (E-22, E-20): the practitioner's own calibration rounds, the selected round's per-brief
 * compare with the deciding clause and reference rationale, and the engagement first-round median (n ≥ 5). A
 * reference is shown only for an item this practitioner has already been scored on (Q-INV-11).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetCalibrationResults } from '@pantheons/contracts/quality';
import { lowerMedian } from '../domain/stats/proportion';
import { latestResults, roundById, roundsOf, type RoundRow } from '../infra/gold';
import { q } from '../infra/sql';
import { isoOrNull, isPract } from './common';

const roundSummary = (r: RoundRow) => ({
  roundId: r.id, roundNo: r.roundNo, purpose: r.purpose, status: r.status, outcome: r.outcome,
  matchedCount: r.matchedCount, scoredCount: r.scoredCount, itemCount: r.itemCount, thresholdCount: r.thresholdCount, completedAt: isoOrNull(r.completedAt),
});

export const getCalibrationResults = defineQuery(GetCalibrationResults, {
  authorize: isPract,
  handler: async (ctx, input) => {
    const me = ctx.actor.practitionerId as string;
    const rounds = await roundsOf(ctx.tx, me, input.engagementId ?? null);
    const selectedRound = input.roundId ? await roundById(ctx.tx, input.roundId) : rounds.find((r) => r.status === 'completed') ?? rounds[0] ?? null;
    if (selectedRound && selectedRound.practitionerId !== me) return ok({ rounds: rounds.map(roundSummary), selected: null });
    let selected = null;
    if (selectedRound) {
      const results = await latestResults(ctx.tx, selectedRound.id);
      const detail = results.length === 0 ? [] : await q(ctx.tx)<{ id: string; gold_item_id: string; reference_values: Record<string, unknown> | null; rationale: string | null }[]>`
        select g.id, g.id as gold_item_id, g.reference_values, g.rationale from quality.gold_items g where g.id = any(${results.map((r) => r.goldItemId)})`;
      const refById = new Map(detail.map((d) => [d.gold_item_id, d]));
      // First-round median of the engagement's practitioners (n ≥ 5), for context (16 §5.2).
      let engagementFirstRoundMedian: { value: number; n: number } | null = null;
      if (selectedRound.engagementId) {
        const firsts = await q(ctx.tx)<{ matched: number }[]>`
          select matched_count as matched from quality.calibration_rounds
           where engagement_id = ${selectedRound.engagementId} and round_no = 1 and status = 'completed' and matched_count is not null`;
        if (firsts.length >= 5) {
          const m = lowerMedian(firsts.map((f) => f.matched));
          if (m !== null) engagementFirstRoundMedian = { value: m, n: firsts.length };
        }
      }
      selected = {
        roundId: selectedRound.id,
        status: selectedRound.status,
        outcome: selectedRound.outcome,
        firstCompletedOutcome: selectedRound.firstCompletedOutcome,
        itemCount: selectedRound.itemCount,
        thresholdCount: selectedRound.thresholdCount,
        matchedCount: selectedRound.matchedCount,
        scoredCount: selectedRound.scoredCount,
        pendingDisputeCount: selectedRound.pendingDisputeCount,
        results: results.map((r) => ({
          resultId: r.id, goldItemId: r.goldItemId, briefId: r.briefId, isMatch: r.isMatch, status: r.status, resultVersion: r.resultVersion,
          decidingClauseId: r.decidingClauseId, unitResults: r.unitResults,
          rationale: refById.get(r.goldItemId)?.rationale ?? null,
          corrected: r.resultVersion > 1,
        })),
        engagementFirstRoundMedian,
      };
    }
    return ok({ rounds: rounds.map(roundSummary), selected });
  },
});
