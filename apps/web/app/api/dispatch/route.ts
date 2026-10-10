/**
 * `POST /api/dispatch` — the minute dispatcher's door (26 §4.4, ADR-0020). The jobs Worker's single
 * `* * * * *` Cron Trigger calls this once a minute through the service binding; everything scheduled in
 * Pantheons happens because of this request.
 *
 * Why this is a route of its own and not `POST /api/jobs/platform.dispatch_due_jobs`: that door requires a
 * `running` `platform.job_runs` row for the run id in the token, and the dispatcher is the thing that creates
 * run rows. It is the one job that cannot have one beforehand, so it authenticates on the job token alone.
 *
 * A verification pass found this layer entirely missing: `apps/jobs` only pinged `/api/health`,
 * `platform.schedules` held no rows, and so none of the declared jobs could fire — and because
 * `platform.TriggerJobManually` starts with a schedule lookup, none could be run by hand either.
 *
 * How a job runs is NOT decided here. `resolveJob` (`@/server/job-dispatch`) answers that once for both doors,
 * so this route and `POST /api/jobs/<job>` cannot drift: each door deciding for itself is what would have let
 * `comms.deliver_messages` run as a plain command and report `succeeded` while sending no mail at all.
 *
 *   1. `Authorization: Bearer <job token>` for job `platform.dispatch_due_jobs`, issuer `jobs` (36 §3).
 *   2. One tick: sync the release's schedules if they are not synced, relay the outbox, claim every due slot,
 *      run each claim the way `resolveJob` says, finish each run.
 *   3. `platform.CheckCriticalSchedules` decides whether the heartbeats may be pinged, and now fails closed
 *      when it has nothing to watch (ADR-0030).
 * Blocked on public hostnames by the same WAF rule as `/api/jobs/*` (30 §3.5 TB7).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { sqlOf, transaction, withActor } from '@pantheons/db';
import { executeCommand, systemActor, type ActorContext, type SchemaName } from '@pantheons/kernel';
import {
  CheckCriticalSchedules,
  DispatchDueJobs,
  ExecuteRetention,
  FinishJobRun,
  RelayOutbox,
  SyncSchedules,
  criticalJobNames,
  deliverEvent,
  executeRetentionFlow,
  loadOutboxEvent,
  peekIssuer,
  RecordConsumerFailure,
  runDispatchTick,
  verifyJobToken,
  type DispatchClaim,
  type DispatchRuntime,
} from '@pantheons/platform';
import { commandEnvironment, runCommand, subscriptions } from '@/server/composition';
import { getDb } from '@/server/db';
import { getServerEnv } from '@/server/env';
import { jobDeclarations, resolveJob, type JobFlow } from '@/server/job-dispatch';

export const dynamic = 'force-dynamic';

const DISPATCH_JOB = 'platform.dispatch_due_jobs';

const problem = (status: number, code: string) => NextResponse.json({ code }, { status, headers: { 'cache-control': 'no-store' } });

/**
 * Module 26's own flow, until it is added to `job-dispatch.ts`'s `flows` map (a one-line change that file's owner
 * holds). `platform.execute_retention` is declared `kind: 'workflow'` precisely because 26 §4.7's sweep calls
 * every module's erase function: one transaction across all of them would let a late failure roll back deletions
 * whose receipts were already written, and a deletion receipt is an append-only fact (CLAUDE.md principle 2).
 */
const PLATFORM_FLOWS: Readonly<Record<string, JobFlow>> = {
  'platform.execute_retention': (correlationId: string) =>
    executeRetentionFlow({
      executeRetention: (input) => runCommand(ExecuteRetention, systemActor('platform.execute_retention', correlationId), input) as never,
      now: () => new Date().toISOString(),
    }),
};

/** Runs one claimed job the way the shared resolver says, then finishes its run. */
async function runClaimedJob(claim: DispatchClaim): Promise<{ status: 'succeeded' | 'failed' | 'skipped'; errorCode: string | null }> {
  const actor: ActorContext = systemActor(claim.jobName as `${SchemaName}.${string}`, claim.correlationId);
  const resolved = resolveJob(claim.jobName);
  const flow: JobFlow | null = PLATFORM_FLOWS[claim.jobName] ?? (resolved.path === 'workflow' ? resolved.run : null);

  if (flow !== null) {
    // Outside any transaction: the flow opens its own per command (00 §10, 26 §4.6).
    let output: Record<string, unknown> = {};
    let failure: string | null = null;
    try {
      const result = await flow(claim.correlationId);
      output = (result ?? {}) as Record<string, unknown>;
      const errorCode = (output as { errorCode?: unknown }).errorCode;
      if (typeof errorCode === 'string') failure = errorCode;
    } catch (error) {
      failure = 'PLATFORM.DEPENDENCY_UNAVAILABLE';
      output = { thrown: error instanceof Error ? error.name : 'unknown' };
    }
    await runCommand(FinishJobRun, actor, { runId: claim.runId, status: failure ? 'failed' : 'succeeded', outputSummary: output, errorCode: failure });
    return { status: failure ? 'failed' : 'succeeded', errorCode: failure };
  }

  if (resolved.path === 'refuse') {
    /*
     * Refused, never run as a plain command. `not_declared` is a schedule row left by another release, which is
     * a skip; `workflow_flow_missing` is a job that needs a flow nobody has registered, and running its command
     * here would hold ONE transaction across a provider call or a cross-module sweep. The resolver returns the
     * reason rather than the code so each door can map it: this one reports JOB_UNKNOWN for a stale row, which
     * is more useful on A-29 than the jobs route's NOT_FOUND.
     */
    const errorCode = resolved.reason === 'not_declared' ? 'PLATFORM.JOB_UNKNOWN' : 'PLATFORM.DEPENDENCY_UNAVAILABLE';
    await runCommand(FinishJobRun, actor, {
      runId: claim.runId,
      status: 'failed',
      outputSummary: { refused: resolved.reason, job: claim.jobName },
      errorCode,
    });
    return { status: resolved.reason === 'not_declared' ? 'skipped' : 'failed', errorCode };
  }

  // `resolved.path` is 'command' here: the 'workflow' path returned above (its flow is never null) and 'refuse'
  // returned just now. The guard keeps that visible to the type checker rather than asserting it.
  if (resolved.path !== 'command') {
    await runCommand(FinishJobRun, actor, { runId: claim.runId, status: 'failed', outputSummary: { refused: 'unresolvable', job: claim.jobName }, errorCode: 'PLATFORM.DEPENDENCY_UNAVAILABLE' });
    return { status: 'failed', errorCode: 'PLATFORM.DEPENDENCY_UNAVAILABLE' };
  }
  const declaration = resolved.declaration;
  let output: Record<string, unknown> = {};
  let failure: string | null = null;
  try {
    const result = await transaction(getDb(), actor, (tx) =>
      executeCommand(
        declaration.command,
        commandEnvironment(tx, actor, { module: declaration.command.module, name: declaration.command.name }),
        declaration.input({ runId: claim.runId, payload: {} }),
      ),
    );
    if (result.ok) output = (result.value ?? {}) as Record<string, unknown>;
    else failure = result.error.code;
  } catch (error) {
    failure = 'PLATFORM.INTERNAL';
    output = { thrown: error instanceof Error ? error.name : 'unknown' };
  }
  await runCommand(FinishJobRun, actor, { runId: claim.runId, status: failure ? 'failed' : 'succeeded', outputSummary: output, errorCode: failure });
  return { status: failure ? 'failed' : 'succeeded', errorCode: failure };
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const issuer = peekIssuer(token);
  if (issuer !== 'jobs') return problem(401, 'PLATFORM.UNAUTHENTICATED');
  const env = getServerEnv();
  const secret = env.JOB_TOKEN_SECRET;
  if (!secret) return problem(503, 'PLATFORM.DEPENDENCY_UNAVAILABLE');
  const verified = await verifyJobToken({ token, secret, expectedJob: DISPATCH_JOB, nowSeconds: Math.floor(Date.now() / 1000) });
  if (!verified.ok) return problem(401, 'PLATFORM.UNAUTHENTICATED');

  const tickActor = systemActor('platform.dispatch_due_jobs', verified.payload.run_id);
  const declared = jobDeclarations();

  const runtime: DispatchRuntime = {
    declarations: declared,
    release: env.RELEASE_SHA,
    environment: env.ENVIRONMENT,
    now: () => new Date().toISOString(),
    schedulesSynced: async () => {
      const rows = await withActor(getDb(), tickActor, async (tx) =>
        sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from platform.schedules where declared_in_release = ${env.RELEASE_SHA}`);
      return (rows[0]?.n ?? 0) > 0;
    },
    syncSchedules: (input) => runCommand(SyncSchedules, tickActor, { release: input.release, environment: env.ENVIRONMENT, declarations: [...input.declarations], dryRun: false }) as never,
    claimDueJobs: (input) => runCommand(DispatchDueJobs, tickActor, input) as never,
    relayOutbox: (input) => runCommand(RelayOutbox, tickActor, { deliveredEventIds: [...input.deliveredEventIds] }) as never,
    runJob: runClaimedJob,
    deliverEvent: async (eventId) => {
      // Without a queue binding the relay delivers inline: the same `deliverEvent` the queue consumer runs, with
      // the same per-consumer receipts, so a redelivery is still a no-op.
      const consumerActor = systemActor('platform.deliver_event', verified.payload.run_id);
      const event = await withActor(getDb(), consumerActor, (tx) => loadOutboxEvent(tx, eventId));
      if (event === null) return { delivered: true };
      await deliverEvent(event, subscriptions, {
        runAsConsumer: (consumer, _event, fn) => {
          const actor = systemActor(consumer as `${SchemaName}.${string}`, verified.payload.run_id);
          return transaction(getDb(), actor, (tx) => fn(commandEnvironment(tx, actor)));
        },
        recordFailure: async (consumer, failedEvent, errorCode) => {
          await runCommand(RecordConsumerFailure, consumerActor, { consumer, event: failedEvent as never, errorCode });
        },
      });
      return { delivered: true };
    },
  };

  const outcome = await runDispatchTick(runtime);

  // The heartbeat verdict. `CheckCriticalSchedules` now fails closed when the schedule table has nothing to
  // watch, so a missing dispatcher can no longer report healthy (ADR-0030: H3 is pinged only on allPass).
  const health = await runCommand(CheckCriticalSchedules, systemActor('platform.check_critical_schedules', verified.payload.run_id), {
    expectedCriticalJobs: criticalJobNames(declared),
  });

  return NextResponse.json(
    {
      tick_at: outcome.tickAt,
      synced: outcome.synced,
      relayed: outcome.relayed,
      relay_lag_seconds: outcome.relayLagSeconds,
      due_count: outcome.dueCount,
      dispatched: outcome.dispatched,
      failures: outcome.failures,
      heartbeat: health.ok ? { all_pass: health.value.allPass, failures: health.value.failures } : { all_pass: false, failures: [health.error.code] },
    },
    { status: outcome.failures.length > 0 ? 207 : 200, headers: { 'cache-control': 'no-store' } },
  );
}
