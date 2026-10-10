/**
 * Runner for Standing's provider-calling (Workflow) jobs, so the jobs door can dispatch them the same way it
 * dispatches vetting's: `runFlowJob(rt, jobName, correlationId)`. Today that is `standing.anchor_chain_day`
 * (18 §4.7 steps 1–4, 31 §6.4), whose FreeTSA and OpenTimestamps calls happen between transactions (00 §10).
 *
 * An unknown job name is not an error: the door may hold job names of modules whose flows are not wired yet, and a
 * failure here would retry for ever. A known job whose anchors are not configured still runs — the anchor ports
 * answer `unavailable`, the day stays `anchor_failed`, and the next run retries (C21: the chain is never silently
 * reported as anchored).
 */
import { ok, type Result } from '@pantheons/kernel';
import { ANCHOR_CHAIN_DAY_JOB } from '../commands/request-chain-anchors';
import { runChainAnchoring } from './chain-anchoring';
import type { StandingRuntime } from './runtime';

/** Job name → flow, the map the jobs door reads (`workflows` in registry.ts is the same table). */
export const flowJobNames = [ANCHOR_CHAIN_DAY_JOB] as const;

export async function runFlowJob(rt: StandingRuntime, jobName: string, correlationId: string): Promise<Result<Record<string, unknown>>> {
  if (jobName === ANCHOR_CHAIN_DAY_JOB) {
    const r = await runChainAnchoring(rt, correlationId);
    return r.ok ? ok({ ...r.value }) : r;
  }
  return ok({ skipped: 'unknown_job' });
}
