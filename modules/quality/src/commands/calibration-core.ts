/** Round completion and recount (16 §4.6 step 3; Q-INV-9 only-improve). */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityCalibrationRoundCompleted } from '@pantheons/contracts/quality';
import { revisedOutcome, roundOutcome, type CalibrationOutcome } from '../domain/calibration';
import { latestResults, setRoundStatus, type RoundRow } from '../infra/gold';
import type { Sql } from '../infra/sql';
import { tid } from './common';

export async function recountRound(ctx: CommandContext, sql: Sql, w: DbTransaction, round: RoundRow): Promise<Result<{ completed: boolean; outcome: string | null }>> {
  const results = await latestResults(w, round.id);
  const scored = results.filter((r) => r.status === 'scored');
  const matched = scored.filter((r) => r.isMatch).length;
  if (round.status !== 'completed') {
    if (results.length < round.itemCount) {
      if (round.status === 'issued') await setRoundStatus(sql, round.id, ['issued'], 'in_progress');
      return ok({ completed: false, outcome: null });
    }
    if (round.status === 'issued') await setRoundStatus(sql, round.id, ['issued'], 'in_progress');
    await setRoundStatus(sql, round.id, ['issued', 'in_progress'], 'scoring');
    const outcome = roundOutcome({ itemCount: round.itemCount, thresholdCount: round.thresholdCount, scored: scored.length, matched });
    await setRoundStatus(sql, round.id, ['scoring'], 'completed', { outcome, matched, scored: scored.length, firstCompleted: outcome, completedAt: ctx.now });
    return emitCompleted(ctx, round, outcome, matched, scored.length);
  }
  const recomputed = roundOutcome({ itemCount: round.itemCount, thresholdCount: round.thresholdCount, scored: scored.length, matched });
  const outcome = revisedOutcome((round.firstCompletedOutcome ?? round.outcome ?? 'below_threshold') as CalibrationOutcome, recomputed);
  const pending = results.filter((r) => r.status === 'excluded_disputed').length;
  await sql`update quality.calibration_rounds set outcome = ${outcome}, matched_count = ${matched}, scored_count = ${scored.length}, pending_dispute_count = ${pending} where id = ${round.id}`;
  return emitCompleted(ctx, round, outcome, matched, scored.length);
}

async function emitCompleted(ctx: CommandContext, round: RoundRow, outcome: string, matched: number, scored: number): Promise<Result<{ completed: boolean; outcome: string }>> {
  const e = await ctx.emit(QualityCalibrationRoundCompleted, { round_id: tid('clr', round.id), practitioner_id: tid('prc', round.practitionerId), engagement_id: tid('eng', round.engagementId), purpose: round.purpose, outcome, matched_count: matched, scored_count: scored }, { aggregateId: round.id, tenantId: round.labOrgId, subjectPractitionerId: round.practitionerId });
  if (!e.ok) return e;
  return ok({ completed: true, outcome });
}
