/**
 * `/api/jobs/<job>[/<step>]` (26 §4.4 step 4, ADR-0020): the only door from the jobs Worker (and CI, and the
 * backup workflow) into module code. Two methods, because 26 §7 names two kinds of endpoint.
 *
 * `POST` — every job that does work. Skeleton of the contract:
 *
 *   1. `Authorization: Bearer <job token>` (36 §3 encoding) verified with the secret its issuer names; CI and
 *      backup tokens only for their allow-lists (35 R-090); `x-run-id` must equal the token's run id.
 *   2. The run must exist in `platform.job_runs`, be `running` and name this job (30 §6.2) — unless the caller is
 *      the one kind that cannot have claimed one. A CI or backup token comes from a GitHub Actions workflow whose
 *      `x-run-id` is its own `GITHUB_RUN_ID`, not a `job_runs` id, so for those issuers the door OPENS the row
 *      (`claimCallerJobRun`, keyed `<issuer>:<run id>`) instead of looking one up. Until it did, every CI-token
 *      POST in 26 §7 — both release phases included — answered 401 however good its token was.
 *   3. The handler runs as `systemActor(<job>)` with the run's correlation id, through module commands only
 *      (01 §8: never raw SQL that bypasses domain rules).
 *   4. `platform.FinishJobRun` records the outcome.
 *
 * `GET` — the query endpoints of 26 §7 (`platform.deploy_guard` "CI token, query";
 * `ops.list_enforcement_tests`, 33 §7.2). Read-only: no run row, no writes, no audit, nothing to finish, and the
 * query's own value is the response body (`deploy-production.yml` reads `.windows[]` from it). The gate, the
 * registry and the reasoning about how a token is bound when there is no run row live in
 * `@/server/job-endpoints`.
 *
 * Blocked on public hostnames by a WAF rule (30 §3.5 TB7); reached through the service binding.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { transaction, withActor } from '@pantheons/db';
import { executeCommand, HTTP_STATUS, kernelError, systemActor, type ActorContext, type SchemaName } from '@pantheons/kernel';
import {
  claimCallerJobRun,
  deliverEvent,
  FinishJobRun,
  loadJobRun,
  loadOutboxEvent,
  peekIssuer,
  RecordConsumerFailure,
  verifyJobToken,
} from '@pantheons/platform';
import { commandEnvironment, runCommand, subscriptions } from '@/server/composition';
import { getDb } from '@/server/db';
import { jobFlowOutcome, resolveJob } from '@/server/job-dispatch';
import { callerRunKey, gateJobQuery, issuerClaimsItsOwnRun, jobCommandEndpoint, jobTokenSecretFor } from '@/server/job-endpoints';

type JobName = `${SchemaName}.${string}`;

const problem = (status: number, code: string) => NextResponse.json({ code }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: NextRequest, context: { params: Promise<{ job: string[] }> }): Promise<NextResponse> {
  const segments = (await context.params).job;
  const jobName = segments[0] ?? '';
  const tokenJob = segments.join('/');
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const issuer = peekIssuer(token);
  if (issuer === null) return problem(401, 'PLATFORM.UNAUTHENTICATED');
  const secret = jobTokenSecretFor(issuer);
  if (!secret) return problem(503, 'PLATFORM.DEPENDENCY_UNAVAILABLE');
  const verified = await verifyJobToken({ token, secret, expectedJob: tokenJob, nowSeconds: Math.floor(Date.now() / 1000) });
  if (!verified.ok || verified.payload.run_id !== request.headers.get('x-run-id')) return problem(401, 'PLATFORM.UNAUTHENTICATED');

  /*
   * Step 2. The dispatcher claims the run row before it calls, so for a `jobs` token the row must already be
   * there, `running`, and name this job (30 §6.2). CI and the backup workflow have no way to insert one — they
   * reach this endpoint and nothing else — so for those issuers the door opens the row itself, keyed on the
   * caller's own run id. `claimCallerJobRun` returns null when that key already has a SUCCEEDED run, which is
   * PLT-6 ("one successful run per slot") applied to a CI step re-posting work it already posted.
   */
  let run: { readonly id: string; readonly correlationId: string };
  if (issuerClaimsItsOwnRun(verified.payload.iss)) {
    const correlationId = crypto.randomUUID();
    const opener: ActorContext = systemActor(jobName as JobName, correlationId);
    const runId = await withActor(getDb(), opener, (tx) =>
      tx.asWriter('platform', (writer) =>
        claimCallerJobRun(writer, { jobName, idempotencyKey: callerRunKey(verified.payload.iss, verified.payload.run_id), correlationId }),
      ),
    );
    if (runId === null) return problem(409, 'PLATFORM.CONFLICT');
    run = { id: runId, correlationId };
  } else {
    const probe = systemActor('platform.run_job', crypto.randomUUID());
    const loaded = await withActor(getDb(), probe, (tx) => loadJobRun(tx, verified.payload.run_id));
    if (loaded === null || loaded.status !== 'running' || loaded.jobName !== jobName) return problem(401, 'PLATFORM.UNAUTHENTICATED');
    run = loaded;
  }

  const actor: ActorContext = systemActor(jobName as JobName, run.correlationId);
  let output: Record<string, unknown> = {};
  let failure: string | null = null;
  const body: unknown = await request.json().catch(() => null);
  const payload: Record<string, unknown> = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

  const resolved = resolveJob(jobName);
  /*
   * A CI-token command endpoint 26 §7 declares but no `jobs.ts` does, because it is not a schedule: nothing
   * dispatches `ops.record_enforcement_tests`, `main.yml`'s `report` job posts to it (33 §5.3 step 6, §7.2).
   * Consulted only where `resolveJob` found nothing, so a schedule always wins and the two doors cannot drift.
   */
  const callerCommand =
    resolved.path === 'refuse' && resolved.reason === 'not_declared' ? jobCommandEndpoint(jobName) : undefined;
  const callerCommandAllowed = callerCommand !== undefined && callerCommand.issuers.includes(verified.payload.iss);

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
      // Shared with `POST /api/dispatch`, which decided this separately and got it wrong for every
      // Result-returning flow (`jobFlowOutcome` in job-dispatch.ts says what that cost).
      const outcome = jobFlowOutcome(await resolved.run(run.correlationId), kernelError('platform', 'dependencyUnavailable').code);
      output = outcome.output;
      failure = outcome.failure;
    } catch {
      failure = kernelError('platform', 'dependencyUnavailable').code;
    }
  } else if (callerCommandAllowed && callerCommand) {
    const result = await transaction(getDb(), actor, (tx) =>
      executeCommand(
        callerCommand.command,
        commandEnvironment(tx, actor, { module: callerCommand.command.module, name: callerCommand.command.name }),
        callerCommand.input(payload),
      ),
    );
    if (result.ok) output = (result.value ?? {}) as Record<string, unknown>;
    else failure = result.error.code;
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

/**
 * `GET /api/jobs/<job>` — the query endpoints of 26 §7 (`platform.deploy_guard` "CI token, query";
 * `ops.list_enforcement_tests`, 33 §7.2). Everything POST checks about the token still holds; what a read-only
 * door drops is the `platform.job_runs` lookup, because a query starts no run (`@/server/job-endpoints` holds the
 * gate and says why that keeps the binding sound).
 *
 * The body is the query's OWN value, not the POST envelope: `deploy-production.yml` reads
 * `jq '[.windows[]? | select(.blocking == true)] | length'` straight off the response, and an `{output: …}`
 * wrapper would make that count 0 for every answer — a guard that always reports "clear". An error result is a
 * non-2xx, which `tooling/ops/src/job-call.ts` exits 1 on, so the deploy fails closed.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ job: string[] }> }): Promise<NextResponse> {
  const segments = (await context.params).job;
  const jobName = segments[0] ?? '';
  const gate = await gateJobQuery({
    jobName,
    tokenJob: segments.join('/'),
    token: request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '',
    runIdHeader: request.headers.get('x-run-id'),
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  if (!gate.ok) return problem(gate.status, gate.code);

  // No run row, so the correlation id is this request's own; the caller's run id travels in the response.
  const actor: ActorContext = systemActor(jobName as JobName, crypto.randomUUID());
  const result = await gate.endpoint.run(actor, request.nextUrl.searchParams);
  if (!result.ok) {
    return NextResponse.json(
      { code: result.error.code, ref_code: result.error.refCode, run_id: gate.runId },
      { status: HTTP_STATUS[result.error.category], headers: { 'cache-control': 'no-store' } },
    );
  }
  return NextResponse.json(result.value, { status: 200, headers: { 'cache-control': 'no-store' } });
}
