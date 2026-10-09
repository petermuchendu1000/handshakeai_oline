/**
 * staffing.ReplayMatchRun (14 §4.5.10; A-08 method tab; I-14): re-evaluates a run from its stored snapshot with the
 * same pure evaluator and compares every rank; the diff must be empty (test `staffing.match_run_replay_is_identical`).
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { ReplayMatchRun } from '@pantheons/contracts/staffing';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { canonicalSha256 } from '../domain/hash';
import { runMatching, type RunInputs } from '../domain/matching';
import { candidatesOf, findRun, runInputs } from '../infra/matching-repo';

export const replayMatchRun = defineQuery(ReplayMatchRun, {
  authorize: staff('data_owner', 'external_auditor', 'supply_ops', 'delivery_lead'),
  handler: async (ctx, input) => {
    const run = await findRun(ctx.tx, input.matchRunId);
    if (!run) return fail(STAFFING_ERRORS.notFound);
    const stored = await runInputs(ctx.tx, run.id);
    if (!stored) return fail(STAFFING_ERRORS.notFound);
    const inputs = stored.snapshot as RunInputs;
    const replay = runMatching(inputs);
    const cands = await candidatesOf(ctx.tx, run.id);
    const differences = [];
    for (const c of cands) {
      const r = replay.candidates.find((x) => x.practitionerId === c.practitionerId);
      if (!r || r.rankPosition !== c.rankPosition || r.eligible !== (c.eligibility === 'eligible')) differences.push({ practitionerRef: c.id, stored: c.rankPosition, replayed: r?.rankPosition ?? null });
    }
    if (replay.candidates.length !== cands.length) differences.push({ practitionerRef: 'count', stored: cands.length, replayed: replay.candidates.length });
    return ok({ matchRunId: run.id, identical: differences.length === 0 && replay.inputSha256 === run.inputSha256, inputHashMatches: canonicalSha256(inputs) === stored.sha256 && replay.inputSha256 === run.inputSha256, differences });
  },
});
