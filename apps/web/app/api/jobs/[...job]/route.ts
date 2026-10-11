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
import { commandEnvironment, runCommand, subscriptions } from '@/server/composition';
import { getDb } from '@/server/db';
import { getServerEnv } from '@/server/env';
import { resolveJob } from '@/server/job-dispatch';

type JobName = `${SchemaName}.${string}`;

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

  const resolved = resolveJob(jobName);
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
  } else if (resolved.path === 'workflow') {
    // Provider-calling flow: the whole thing runs outside any transaction (it opens its own per command).
    try {
      const result = await resolved.run(run.correlationId);
      if (isResultLike(result)) {
        if (result.ok) output = (result.value ?? {}) as Record<string, unknown>;
        else failure = result.error?.code ?? kernelError('platform', 'dependencyUnavailable').code;
      } else {
        output = (result ?? {}) as Record<string, unknown>;
        /*
         * A flow that reports its own failure in its summary (the release phases: `allPassed: false` with an
         * `errorCode`) must fail the RUN, not just say so in the body. CI decides on the HTTP status
         * (`tooling/ops/src/job-call.ts` exits on `response.ok`), and `deploy-production.yml` rolls both Workers
         * back only when the sync step fails — so without this a release sync that installed nothing answered
         * 200 and the deploy stood. The dispatch route has always read `errorCode` this way; both doors must.
         */
        const errorCode = (output as { errorCode?: unknown }).errorCode;
        if (typeof errorCode === 'string') failure = errorCode;
      }
    } catch {
      failure = kernelError('platform', 'dependencyUnavailable').code;
    }
  } else if (resolved.path === 'refuse') {
    // `not_declared`: no such job in this release. `workflow_flow_missing`: the declaration says the work must run
    // outside a transaction and its module registers no flow, so the run fails with a code its owner can see
    // rather than the route quietly doing the thing the declaration says not to do (see job-dispatch.ts).
    failure = resolved.reason === 'not_declared' ? kernelError('platform', 'notFound').code : kernelError('platform', 'dependencyUnavailable').code;
  } else {
    const { declaration } = resolved;
    const result = await transaction(getDb(), actor, (tx) =>
      executeCommand(declaration.command, commandEnvironment(tx, actor), declaration.input({ runId: run.id, payload })),
    );
    if (result.ok) output = (result.value ?? {}) as Record<string, unknown>;
    else failure = result.error.code;
  }

  await runCommand(FinishJobRun, actor, { runId: run.id, status: failure ? 'failed' : 'succeeded', outputSummary: output, errorCode: failure });
  return NextResponse.json({ run_id: run.id, status: failure ? 'failed' : 'succeeded', error_code: failure, output }, { status: failure ? 500 : 200, headers: { 'cache-control': 'no-store' } });
}
