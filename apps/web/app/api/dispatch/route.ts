/**
 * `POST /api/dispatch` — the minute dispatcher's door (26 §4.4, ADR-0020). The jobs Worker's single
 * `* * * * *` Cron Trigger calls this once a minute through the service binding; everything that is scheduled
 * in Pantheons happens because of this request.
 *
 * Why this is a route of its own and not `POST /api/jobs/platform.dispatch_due_jobs`: that door requires a
 * `running` `platform.job_runs` row for the run id in the token, and the dispatcher is the thing that creates
 * run rows. It is the one job that cannot have one beforehand, so it authenticates on the job token alone.
 *
 * A verification pass found this layer entirely missing: `apps/jobs` only pinged `/api/health`,
 * `platform.schedules` held no rows, and so none of the declared jobs could fire — and because
 * `platform.TriggerJobManually` starts with a schedule lookup, none could be run by hand either.
 *
 *   1. `Authorization: Bearer <job token>` for job `platform.dispatch_due_jobs`, issuer `jobs` (36 §3).
 *   2. One tick: sync the release's schedules if they are not synced, relay the outbox, claim every due slot,
 *      run each claimed job's command as `systemActor(<job>)`, finish each run.
 *   3. `platform.CheckCriticalSchedules` decides whether the heartbeats may be pinged, and now fails closed
 *      when it has nothing to watch.
 * Blocked on public hostnames by the same WAF rule as `/api/jobs/*` (30 §3.5 TB7).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { transaction, withActor } from '@pantheons/db';
import { executeCommand, systemActor, type ActorContext, type SchemaName } from '@pantheons/kernel';
import {
  CheckCriticalSchedules,
  DispatchDueJobs,
  FinishJobRun,
  RelayOutbox,
  SyncSchedules,
  criticalJobNames,
  deliverEvent,
  loadOutboxEvent,
  peekIssuer,
  RecordConsumerFailure,
  runDispatchTick,
  verifyJobToken,
  type DispatchClaim,
  type DispatchRuntime,
} from '@pantheons/platform';
import * as comms from '@pantheons/comms';
import * as labs from '@pantheons/labs';
import * as platform from '@pantheons/platform';
import * as profile from '@pantheons/profile';
import { commandEnvironment, jobs, runCommand, subscriptions } from '@/server/composition';
import { commsRuntime } from '@/server/comms-runtime';
import { getDb } from '@/server/db';
import { getServerEnv } from '@/server/env';
import { labsRuntime } from '@/server/labs-runtime';
import { profileRuntime } from '@/server/profile-runtime';

export const dynamic = 'force-dynamic';

const DISPATCH_JOB = 'platform.dispatch_due_jobs';

const problem = (status: number, code: string) => NextResponse.json({ code }, { status, headers: { 'cache-control': 'no-store' } });

/**
 * A flow a claimed job runs instead of a single command: 22's `workflows`, 26's `workflows`, and 11's and 13's
 * `providerJobs`. Each opens its own short transactions, so none of them may run inside one (00 §10, 26 §4.6).
 */
const flowRunners: Readonly<Record<string, (correlationId: string) => Promise<unknown>>> = {
  ...Object.fromEntries(Object.entries(comms.workflows).map(([name, fn]) => [name, (c: string) => (fn as (rt: ReturnType<typeof commsRuntime>, c: string) => Promise<unknown>)(commsRuntime(), c)])),
  ...Object.fromEntries(Object.entries(profile.providerJobs).map(([name, j]) => [name, (c: string) => j.run(profileRuntime(), c)])),
  ...Object.fromEntries(Object.entries(labs.providerJobs).map(([name, j]) => [name, (c: string) => j.run(labsRuntime(), c)])),
  'platform.execute_retention': () =>
    platform.executeRetentionFlow({
      // Each group of batches is its own transaction: a late failure never rolls back a receipt already written.
      executeRetention: (input) => runCommand(platform.ExecuteRetention, systemActor('platform.execute_retention'), input) as never,
      now: () => new Date().toISOString(),
    }),
};

/**
 * The declarations of the running release. There are TWO declaration sites and the sync must read both: besides
 * each module's `jobs.ts`, 11 Profile and 13 Labs declare scheduled jobs in a `providerJobs` map that carries its
 * own `cron`, because the kernel's `JobDeclaration` has no flow slot. A sync that read only `jobs` would leave
 * those seven with no schedule row — invisible even after the dispatcher works, which is the very failure this
 * route exists to end.
 */
function declarations(): DispatchRuntime['declarations'] {
  const fromJobs = [...jobs.values()].map((j) => ({
    jobName: j.jobName,
    cron: j.cron,
    kind: j.kind,
    maxRuntimeSeconds: j.maxRuntimeSeconds,
    isCommitmentCritical: j.isCommitmentCritical,
    environmentScope: j.environmentScope,
    ownerModule: j.jobName.split('.')[0] as string,
  }));
  const known = new Set(fromJobs.map((j) => j.jobName));
  const fromProviders: DispatchRuntime['declarations'][number][] = [];
  const addProviderJob = (jobName: string, cron: string, environmentScope: 'production' | 'all'): void => {
    if (known.has(jobName)) return;
    known.add(jobName);
    fromProviders.push({
      jobName,
      cron,
      kind: 'workflow',
      // A provider-calling flow runs outside a transaction; 300 s is the longest a dispatched flow may take
      // before `platform.sweep_stuck_job_runs` times its run out.
      maxRuntimeSeconds: 300,
      isCommitmentCritical: false,
      environmentScope,
      ownerModule: jobName.split('.')[0] as string,
    });
  };
  for (const [jobName, j] of Object.entries(profile.providerJobs)) addProviderJob(jobName, j.cron, 'all');
  for (const [jobName, j] of Object.entries(labs.providerJobs)) addProviderJob(jobName, j.cron, j.environmentScope);
  return [...fromJobs, ...fromProviders];
}

/** Runs one claimed job's command and finishes its run, exactly as `POST /api/jobs/<job>` does. */
async function runClaimedJob(claim: DispatchClaim): Promise<{ status: 'succeeded' | 'failed' | 'skipped'; errorCode: string | null }> {
  const actor: ActorContext = systemActor(claim.jobName as `${SchemaName}.${string}`, claim.correlationId);
  const flow = flowRunners[claim.jobName];
  if (flow) {
    // Outside any transaction: the flow opens its own per command (00 §10).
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

  const declaration = jobs.get(claim.jobName);
  /*
   * REFUSE rather than run the command. A job declared `kind: 'workflow'` needs a flow that opens its own short
   * transactions; running its command here would hold ONE transaction across a provider call or a cross-module
   * sweep. `POST /api/jobs/<job>` already refuses this; this door must refuse it identically, or the risk simply
   * returns through a second route — which is what `staffing.issue_ending_notices`, `standing.anchor_chain_day`
   * and `platform.execute_retention` would have done here.
   * [to adopt] The integration owner is extracting a shared `resolveJob(jobName)` into `apps/web/src/server/`;
   * when it lands, `flowRunners` and this branch become one call to it, so the two doors cannot drift again.
   */
  if (declaration && declaration.kind === 'workflow') {
    await runCommand(FinishJobRun, actor, {
      runId: claim.runId,
      status: 'failed',
      outputSummary: { refused: 'workflow_without_registered_flow', job: claim.jobName },
      errorCode: 'PLATFORM.DEPENDENCY_UNAVAILABLE',
    });
    return { status: 'failed', errorCode: 'PLATFORM.DEPENDENCY_UNAVAILABLE' };
  }
  if (!declaration) {
    // A schedule row for a job this release does not declare: skip the run rather than fail the whole tick.
    await runCommand(FinishJobRun, actor, { runId: claim.runId, status: 'failed', outputSummary: { skipped: 'not_in_release' }, errorCode: 'PLATFORM.JOB_UNKNOWN' });
    return { status: 'skipped', errorCode: 'PLATFORM.JOB_UNKNOWN' };
  }
  let output: Record<string, unknown> = {};
  let failure: string | null = null;
  try {
    const result = await transaction(getDb(), actor, (tx) =>
      executeCommand(declaration.command, commandEnvironment(tx, actor, { module: declaration.command.module, name: declaration.command.name }), declaration.input({ runId: claim.runId, payload: {} })),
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
  const declared = declarations();

  const runtime: DispatchRuntime = {
    declarations: declared,
    release: env.RELEASE_SHA,
    environment: env.ENVIRONMENT,
    now: () => new Date().toISOString(),
    schedulesSynced: async () => {
      const rows = await withActor(getDb(), tickActor, (tx) =>
        tx.sql<{ n: number }[]>`select count(*)::int as n from platform.schedules where declared_in_release = ${env.RELEASE_SHA}`);
      return (rows[0]?.n ?? 0) > 0;
    },
    syncSchedules: (input) => runCommand(SyncSchedules, tickActor, { ...input, dryRun: false }) as never,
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
