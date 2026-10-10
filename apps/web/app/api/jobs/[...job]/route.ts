/**
 * `POST /api/jobs/<job>[/<step>]` (26 §4.4 step 4, ADR-0020): the only door from the jobs Worker (and CI, and the
 * backup workflow) into module code. Skeleton of the contract every job uses:
 *
 *   1. `Authorization: Bearer <job token>` (36 §3 encoding) verified with the secret its issuer names; CI and
 *      backup tokens only for their allow-lists (35 R-090); `x-run-id` must equal the token's run id.
 *   2. The run must exist in `platform.job_runs`, be `running` and name this job (30 §6.2).
 *   3. The handler runs as `systemActor(<job>)` with the run's correlation id, through module commands only
 *      (01 §8: never raw SQL that bypasses domain rules).
 *   4. `platform.FinishJobRun` records the outcome.
 * Blocked on public hostnames by a WAF rule (30 §3.5 TB7); reached through the service binding.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { transaction, withActor } from '@pantheons/db';
import { executeCommand, kernelError, systemActor, type ActorContext, type SchemaName } from '@pantheons/kernel';
import {
  deliverEvent,
  FinishJobRun,
  loadJobRun,
  loadOutboxEvent,
  peekIssuer,
  RecordConsumerFailure,
  verifyJobToken,
  type JobTokenIssuer,
} from '@pantheons/platform';
import * as comms from '@pantheons/comms';
import * as labs from '@pantheons/labs';
import * as profile from '@pantheons/profile';
import { commandEnvironment, jobs, runCommand, subscriptions } from '@/server/composition';
import { commsRuntime } from '@/server/comms-runtime';
import { getDb } from '@/server/db';
import { getServerEnv } from '@/server/env';
import { labsRuntime } from '@/server/labs-runtime';
import { profileRuntime } from '@/server/profile-runtime';

type JobName = `${SchemaName}.${string}`;

/**
 * Provider-calling jobs: the whole flow runs OUTSIDE a transaction (00 §10, 26 §4.6), through its module runtime,
 * which opens its own short transactions per command. The single-command path below handles every other job.
 *
 * A module declares such a job in one of two places, because the kernel `JobDeclaration` has no flow slot (11 and
 * 13 both reported this): `kind: 'workflow'` in its `jobs.ts`, or an entry in its `providerJobs` / `workflows` map,
 * which carries its own `cron` and so is a schedule declaration in its own right. Seven jobs exist only in the
 * second form — `labs.render_sow_pdf`, `labs.sync_invoice_to_provider`, `labs.sync_billing_customer`,
 * `labs.reconcile_provider_invoices`, `profile.run_registry_lookup`, `profile.check_registry_health`,
 * `profile.purge_vendor_identity_data`. They are scheduled jobs, not event-triggered ones, so whatever syncs
 * `platform.schedules` has to read BOTH maps or those seven will never get a schedule row. [reported]
 *
 * `profile.reconcile_identity_sessions` is declared `kind: 'short'` yet has a flow here, and 11's own header says
 * the route "needs to call the flow". The flow wins, deliberately: the declaration cannot express it until the
 * kernel gains a flow slot, so flipping the route to honour `kind` would run the DB-only command and silently skip
 * the provider reconciliation. [reported to the kernel owner with 11 and 13]
 *
 * Standing's and vetting's provider jobs are not wired here (their runtimes are pending).
 */
const workflowRunners: Readonly<Record<string, (correlationId: string) => Promise<unknown>>> = {
  ...Object.fromEntries(Object.entries(comms.workflows).map(([name, fn]) => [name, (c: string) => (fn as (rt: ReturnType<typeof commsRuntime>, c: string) => Promise<unknown>)(commsRuntime(), c)])),
  ...Object.fromEntries(Object.entries(profile.providerJobs).map(([name, j]) => [name, (c: string) => j.run(profileRuntime(), c)])),
  ...Object.fromEntries(Object.entries(labs.providerJobs).map(([name, j]) => [name, (c: string) => j.run(labsRuntime(), c)])),
};

/** A flow that returns a kernel `Result` (comms workflows) vs one that returns a plain summary (provider jobs). */
function isResultLike(v: unknown): v is { ok: boolean; value?: unknown; error?: { code?: string } } {
  return typeof v === 'object' && v !== null && 'ok' in v && typeof (v as { ok: unknown }).ok === 'boolean';
}

function secretFor(issuer: JobTokenIssuer): string | undefined {
  const env = getServerEnv();
  return issuer === 'jobs' ? env.JOB_TOKEN_SECRET : issuer === 'ci' ? env.CI_JOB_TOKEN_SECRET : env.BACKUP_JOB_TOKEN_SECRET;
}

const problem = (status: number, code: string) => NextResponse.json({ code }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: NextRequest, context: { params: Promise<{ job: string[] }> }): Promise<NextResponse> {
  const segments = (await context.params).job;
  const jobName = segments[0] ?? '';
  const tokenJob = segments.join('/');
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const issuer = peekIssuer(token);
  if (issuer === null) return problem(401, 'PLATFORM.UNAUTHENTICATED');
  const secret = secretFor(issuer);
  if (!secret) return problem(503, 'PLATFORM.DEPENDENCY_UNAVAILABLE');
  const verified = await verifyJobToken({ token, secret, expectedJob: tokenJob, nowSeconds: Math.floor(Date.now() / 1000) });
  if (!verified.ok || verified.payload.run_id !== request.headers.get('x-run-id')) return problem(401, 'PLATFORM.UNAUTHENTICATED');

  const probe = systemActor('platform.run_job', crypto.randomUUID());
  const run = await withActor(getDb(), probe, (tx) => loadJobRun(tx, verified.payload.run_id));
  if (run === null || run.status !== 'running' || run.jobName !== jobName) return problem(401, 'PLATFORM.UNAUTHENTICATED');

  const actor: ActorContext = systemActor(jobName as JobName, run.correlationId);
  let output: Record<string, unknown> = {};
  let failure: string | null = null;
  const body: unknown = await request.json().catch(() => null);
  const payload: Record<string, unknown> = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

  if (jobName === 'platform.deliver_event') {
    const eventId = typeof payload['event_id'] === 'string' ? payload['event_id'] : null;
    const event = eventId ? await withActor(getDb(), actor, (tx) => loadOutboxEvent(tx, eventId)) : null;
    // An unknown event id is a no-op after a restore (ADR-0028).
    output = event
      ? await deliverEvent(event, subscriptions, {
          runAsConsumer: (consumer, _event, fn) => {
            const consumerActor = systemActor(consumer as JobName, run.correlationId);
            return transaction(getDb(), consumerActor, (tx) => fn(commandEnvironment(tx, consumerActor)));
          },
          recordFailure: async (consumer, failedEvent, errorCode) => {
            await runCommand(RecordConsumerFailure, actor, { consumer, event: failedEvent as never, errorCode });
          },
        })
      : { skipped: 'unknown_event' };
  } else if (workflowRunners[jobName]) {
    // Provider-calling workflow: run the whole flow outside any transaction (it opens its own per command).
    try {
      const result = await workflowRunners[jobName]!(run.correlationId);
      if (isResultLike(result)) {
        if (result.ok) output = (result.value ?? {}) as Record<string, unknown>;
        else failure = result.error?.code ?? kernelError('platform', 'dependencyUnavailable').code;
      } else {
        output = (result ?? {}) as Record<string, unknown>;
      }
    } catch {
      failure = kernelError('platform', 'dependencyUnavailable').code;
    }
  } else {
    const declaration = jobs.get(jobName);
    if (!declaration) {
      failure = kernelError('platform', 'notFound').code;
    } else if (declaration.kind === 'workflow') {
      /*
       * Declared a workflow, but its module registers no flow above: `staffing.issue_ending_notices`,
       * `standing.anchor_chain_day` and `platform.execute_retention`, all three commitment-critical. Running them
       * on the single-command path would put a long, cross-module operation inside ONE transaction — retention
       * executes deletes across every module's tables and would hold locks for as long as that takes. Refusing is
       * the safe reading of the declaration: the run is recorded `failed` with a code its owner can see, instead of
       * the route quietly doing the thing the declaration says not to do. [reported to 14, 18 and 26]
       */
      failure = kernelError('platform', 'dependencyUnavailable').code;
    } else {
      const result = await transaction(getDb(), actor, (tx) =>
        executeCommand(declaration.command, commandEnvironment(tx, actor), declaration.input({ runId: run.id, payload })),
      );
      if (result.ok) output = (result.value ?? {}) as Record<string, unknown>;
      else failure = result.error.code;
    }
  }

  await runCommand(FinishJobRun, actor, { runId: run.id, status: failure ? 'failed' : 'succeeded', outputSummary: output, errorCode: failure });
  return NextResponse.json({ run_id: run.id, status: failure ? 'failed' : 'succeeded', error_code: failure, output }, { status: failure ? 500 : 200, headers: { 'cache-control': 'no-store' } });
}
