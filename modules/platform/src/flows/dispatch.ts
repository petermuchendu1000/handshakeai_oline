/**
 * The dispatch tick as an application service (37 §8). A flow, not a command, because it has to run OTHER
 * modules' job commands, and the job registry lives in the composition root (37 §1): a command may not reach it.
 *
 * One tick (26 §4.4, ADR-0020):
 *   1. `SyncSchedules` when the release has not been synced yet, so a fresh deploy has schedule rows before its
 *      first tick instead of after a release step nobody ran.
 *   2. `RelayOutbox` claims a batch; the queue send happens here, outside the claim's transaction, and the
 *      delivered ids are confirmed on the next call. Without a queue binding the events are delivered inline,
 *      which is what the local stack and a single-Worker deployment need.
 *   3. `DispatchDueJobs` claims every due slot; each claim's command runs through `runJob`, then `FinishJobRun`.
 *   4. The heartbeat is reported, never asserted: `CheckCriticalSchedules` decides whether H1/H3 may be pinged.
 */
import type { Result } from '@pantheons/kernel';

export interface DispatchClaim {
  readonly jobName: string;
  readonly runId: string;
  readonly correlationId: string;
  readonly dueAt: string;
  readonly kind: 'short' | 'workflow';
  readonly maxRuntimeSeconds: number;
}

export interface DispatchRuntime {
  /** The declarations of the running release, for the first-tick sync and the critical-job expectation. */
  readonly declarations: readonly {
    readonly jobName: string;
    readonly cron: string;
    readonly kind: 'short' | 'workflow';
    readonly maxRuntimeSeconds: number;
    readonly isCommitmentCritical: boolean;
    readonly environmentScope: 'production' | 'all';
    readonly ownerModule: string;
  }[];
  readonly release: string;
  readonly environment: 'local' | 'ci' | 'preview' | 'staging' | 'production';
  /** Runs `platform.SyncSchedules`. */
  syncSchedules(input: { release: string; environment: string; declarations: DispatchRuntime['declarations'] }): Promise<Result<{ upsertedCount: number; disabledCount: number }>>;
  /** Runs `platform.DispatchDueJobs`. */
  claimDueJobs(input: { tickAt: string }): Promise<Result<{ claims: readonly DispatchClaim[]; dueCount: number }>>;
  /** Runs `platform.RelayOutbox`. */
  relayOutbox(input: { deliveredEventIds: readonly string[] }): Promise<Result<{ claimed: readonly { eventId: string }[]; deletedCount: number; lagSeconds: number }>>;
  /** Runs one claimed job's command and finishes its run; resolves to the run's outcome. */
  runJob(claim: DispatchClaim): Promise<{ status: 'succeeded' | 'failed' | 'skipped'; errorCode: string | null }>;
  /** Delivers one relayed event (the queue in production, inline on a single Worker). */
  deliverEvent(eventId: string): Promise<{ delivered: boolean }>;
  /** Whether `platform.schedules` already holds this release's rows. */
  schedulesSynced(): Promise<boolean>;
  readonly now: () => string;
}

export interface TickOutcome {
  readonly tickAt: string;
  readonly synced: { upsertedCount: number; disabledCount: number } | null;
  readonly relayed: number;
  readonly relayLagSeconds: number;
  readonly dispatched: { jobName: string; runId: string; status: 'succeeded' | 'failed' | 'skipped'; errorCode: string | null }[];
  readonly dueCount: number;
  readonly failures: string[];
}

/**
 * Runs one tick. Never throws for an expected outcome: a job that fails is reported in `dispatched` with its
 * error code, so the tick itself still advances every other schedule.
 */
export async function runDispatchTick(rt: DispatchRuntime): Promise<TickOutcome> {
  const tickAt = rt.now();
  const failures: string[] = [];

  let synced: TickOutcome['synced'] = null;
  if (!(await rt.schedulesSynced())) {
    const result = await rt.syncSchedules({ release: rt.release, environment: rt.environment, declarations: rt.declarations });
    if (result.ok) synced = { upsertedCount: result.value.upsertedCount, disabledCount: result.value.disabledCount };
    else failures.push(`sync:${result.error.code}`);
  }

  let relayed = 0;
  let relayLagSeconds = 0;
  const claimedBatch = await rt.relayOutbox({ deliveredEventIds: [] });
  if (!claimedBatch.ok) {
    failures.push(`relay:${claimedBatch.error.code}`);
  } else {
    relayLagSeconds = claimedBatch.value.lagSeconds;
    const delivered: string[] = [];
    for (const event of claimedBatch.value.claimed) {
      const outcome = await rt.deliverEvent(event.eventId);
      if (outcome.delivered) delivered.push(event.eventId);
    }
    // Only confirmed events release their pending row; the rest become available when the claim lapses.
    if (delivered.length > 0) {
      const confirmed = await rt.relayOutbox({ deliveredEventIds: delivered });
      if (!confirmed.ok) failures.push(`relay_confirm:${confirmed.error.code}`);
      else relayed = confirmed.value.deletedCount;
    }
  }

  const claims = await rt.claimDueJobs({ tickAt });
  const dispatched: TickOutcome['dispatched'] = [];
  let dueCount = 0;
  if (!claims.ok) {
    failures.push(`dispatch:${claims.error.code}`);
  } else {
    dueCount = claims.value.dueCount;
    for (const claim of claims.value.claims) {
      const outcome = await rt.runJob(claim);
      dispatched.push({ jobName: claim.jobName, runId: claim.runId, status: outcome.status, errorCode: outcome.errorCode });
      if (outcome.status === 'failed') failures.push(`${claim.jobName}:${outcome.errorCode ?? 'failed'}`);
    }
  }

  return { tickAt, synced, relayed, relayLagSeconds, dispatched, dueCount, failures };
}

/** The commitment-critical job names of a release, for `CheckCriticalSchedules`' expectation list. */
export function criticalJobNames(declarations: DispatchRuntime['declarations']): string[] {
  return declarations.filter((d) => d.isCommitmentCritical).map((d) => d.jobName).sort();
}
