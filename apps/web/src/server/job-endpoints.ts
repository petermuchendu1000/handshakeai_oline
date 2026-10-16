/**
 * The CI- and backup-token endpoints of `/api/jobs/<job>` that are NOT schedules (26 §4.4 step 4, §7's last five
 * rows; 33 §5.4, §7.2; 35 R-090; ADR-0032). `job-dispatch.ts` answers "how does this *job* run" for the two
 * dispatcher doors; this file answers the other question the same URL is asked, and which had no answer at all:
 * **how does a thing CI calls run, when nothing dispatches it and no `platform.job_runs` row exists yet.**
 *
 * `resolveJob` resolves only from the schedule registry and the flow maps, so every endpoint in 26 §7 whose
 * trigger is "CI token" answered `not_declared` → `PLATFORM.NOT_FOUND`, and the three that are not even in a
 * `jobs.ts` (`platform.deploy_guard`, `ops.list_enforcement_tests`, `ops.record_enforcement_tests`) could not be
 * reached by any route. `platform.deploy_guard` is the expensive one: `deploy-production.yml`'s gate step fails
 * closed on a non-ok response, so no production deploy could ever pass its own guard.
 *
 * Two kinds of endpoint, because 26 §7 names two kinds:
 *
 *   1. **Query endpoints** (`GET`). `platform.deploy_guard` ("CI token, query") and
 *      `ops.list_enforcement_tests` (33 §7.2: "asks production for the registered control test names,
 *      `GET /api/jobs/ops.list_enforcement_tests`"). Read-only: no run row, no writes, no audit of a write, and
 *      nothing to finish. The read-only part is mechanical, not a promise — see `readOnly` below.
 *   2. **Command endpoints** (`POST`). `ops.record_enforcement_tests` (33 §5.3 step 6, §7.2) writes, so it is a
 *      command with a `platform.job_runs` row like every other job; the row is opened by the door, because the
 *      caller is a GitHub Actions workflow that cannot open one (`claimCallerJobRun`, 26 §4.4).
 *
 * **Token binding with no run row.** Verification is unchanged: the issuer selects the secret, `verifyJobToken`
 * still enforces the v1 encoding, `JOB_TOKEN_MAX_TTL_SECONDS` (300 s), the ±30 s skew, `expectedJob` and the
 * issuer allow-list (36 §3, 35 R-090), and `x-run-id` must still equal the token's `run_id` — so a token minted
 * for one job and run cannot be replayed for another. What a GET drops is only the *database* half of the POST
 * check (30 §6.2 "the run ID must exist in `platform.job_runs`"), because a read-only query starts no run and
 * must write nothing to be allowed to read. The run id a CI token carries is the caller's `GITHUB_RUN_ID`, never
 * a `job_runs` id, which is also why the POST door must open the row itself rather than look one up.
 */
import 'server-only';
import { ListEnforcementTests, RecordEnforcementTests } from '@pantheons/ops';
import { peekIssuer, verifyJobToken, type JobTokenIssuer } from '@pantheons/platform';
import { DeployGuard } from '@pantheons/contracts/platform';
import { withActor, type PgTransaction } from '@pantheons/db';
import {
  executeCommand,
  type ActorContext,
  type CommandDefinition,
  type DbTransaction,
  type Result,
  type SchemaName,
} from '@pantheons/kernel';
import type { z } from 'zod';
import { commandEnvironment, runQuery } from './composition';
import { getDb } from './db';
import { getServerEnv } from './env';

/** What a GET endpoint answers with, at the TOP level of the response body (see `JobQueryEndpoint.run`). */
export type JobQueryResult = Result<unknown>;

export interface JobQueryEndpoint {
  /** Issuers allowed through this door. The token's own allow-list (35 R-090) still applies on top. */
  readonly issuers: readonly JobTokenIssuer[];
  /**
   * Runs the read and returns its Result. The route serialises `value` **unwrapped**: `deploy-production.yml`
   * reads `jq '[.windows[]? | select(.blocking == true)] | length'` from the response body, so an envelope of
   * the POST door's shape (`{run_id, status, output}`) would make every `windows[]` unreadable and every deploy
   * read as "no blocking window" — the exact failure the guard exists to prevent.
   */
  readonly run: (actor: ActorContext, params: URLSearchParams) => Promise<JobQueryResult>;
}

export interface JobCommandEndpoint {
  readonly issuers: readonly JobTokenIssuer[];
  /** The command the POST runs, inside one transaction, with a run row the door opened. */
  readonly command: CommandDefinition<string, z.ZodType, unknown>;
  readonly input: (payload: Record<string, unknown>) => unknown;
}

/**
 * A transaction that cannot become a writer. `asWriter` and `asRetention` are the only ways module code reaches a
 * role that may write (00 §5.2), so refusing both is what makes "a GET door is read-only" a property of the door
 * rather than a claim about the handler: a command that tried to write through this would throw before any
 * statement ran, and the request would fail — never write.
 *
 * It stays the same `PgTransaction` underneath (a Proxy keeps `instanceof`, which `sqlOf` checks), so module
 * `infra/` SQL still works and RLS still applies as `app_system`.
 */
function readOnly(tx: PgTransaction): DbTransaction {
  const refuse = (what: string) => (): never => {
    throw new Error(`${what} is not available on a read-only job query door (26 §7 "CI token, query")`);
  };
  return new Proxy(tx, {
    get(target, property, receiver): unknown {
      if (property === 'asWriter') return refuse('asWriter');
      if (property === 'asRetention') return refuse('asRetention');
      return Reflect.get(target, property, receiver);
    },
  }) as unknown as DbTransaction;
}

/**
 * Runs a command that only reads, on a door that may not write. `ops.ListEnforcementTests` is such a command
 * (26 §7 and 25 §7 both call it a CI endpoint; `consequential: false`, its handler only selects), and giving it a
 * second identity as a query would be two names for one thing — the kind of drift this repository keeps paying
 * for. So it runs as the command it is, fenced by `readOnly`.
 */
function runReadOnlyCommand<TIn extends z.ZodType, TOut>(
  definition: CommandDefinition<string, TIn, TOut>,
  actor: ActorContext,
  input: z.input<TIn>,
): Promise<Result<TOut>> {
  return withActor(getDb(), actor, (tx) =>
    executeCommand(definition, commandEnvironment(readOnly(tx), actor, { module: definition.module, name: definition.name }), input),
  );
}

/** One `--query key=value` pair `tooling/ops/src/job-call.ts` appends. Absent (and empty) is absent, not `''`. */
function param(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key);
  return value === null || value === '' ? undefined : value;
}

/**
 * `GET /api/jobs/<job>`: the query endpoints of 26 §7. `platform.deploy_guard` takes the workflow's
 * `--query incident=INC-…` (ADR-0032 item 3: a deploy may name the critical incident it fixes).
 */
export const JOB_QUERY_ENDPOINTS: Readonly<Record<string, JobQueryEndpoint>> = {
  'platform.deploy_guard': {
    issuers: ['ci'],
    run: (actor, params) => {
      const incident = param(params, 'incident');
      return runQuery(DeployGuard, actor, incident === undefined ? {} : { incident });
    },
  },
  'ops.list_enforcement_tests': {
    issuers: ['ci'],
    run: (actor, params) => {
      const commitSha = param(params, 'commitSha');
      return runReadOnlyCommand(ListEnforcementTests, actor, commitSha === undefined ? {} : { commitSha });
    },
  },
};

/**
 * `POST /api/jobs/<job>` for CI-token commands that no `jobs.ts` declares. `platform.release_preflight` and
 * `platform.release_sync` are NOT here: they are already registered flows, and `resolveJob` finds them — all they
 * lacked was the run row the door now opens. `platform.record_restore_drill` and `platform.issue_backup_urls`
 * are not here either, because 26 has no command for them yet (26 §7 declares both; nothing implements them).
 */
export const JOB_COMMAND_ENDPOINTS: Readonly<Record<string, JobCommandEndpoint>> = {
  'ops.record_enforcement_tests': {
    issuers: ['ci'],
    command: RecordEnforcementTests as unknown as CommandDefinition<string, z.ZodType, unknown>,
    // 33 §5.3 step 6: `main.yml`'s `report` job posts `.enforcement/results.json` whole (36 §3 "Enforcement
    // results file"), and that file IS `ops.RecordEnforcementTests.input`.
    input: (payload) => payload,
  },
};

export const jobCommandEndpoint = (jobName: string): JobCommandEndpoint | undefined => JOB_COMMAND_ENDPOINTS[jobName];

/** The issuer whose secret signs a token (36 §3). Undefined when this deployment holds no such secret. */
export function jobTokenSecretFor(issuer: JobTokenIssuer): string | undefined {
  const env = getServerEnv();
  return issuer === 'jobs' ? env.JOB_TOKEN_SECRET : issuer === 'ci' ? env.CI_JOB_TOKEN_SECRET : env.BACKUP_JOB_TOKEN_SECRET;
}

export interface JobQueryGateInput {
  /** `segments[0]`: the job, which is also the system actor's job and the owner of the endpoint. */
  readonly jobName: string;
  /** `segments.join('/')`: what the token signed (`<job>` or `<job>/<step>`). */
  readonly tokenJob: string;
  /** The bare token from `Authorization: Bearer <token>`. */
  readonly token: string;
  readonly runIdHeader: string | null;
  readonly nowSeconds: number;
}

export type JobQueryGate =
  | { readonly ok: true; readonly endpoint: JobQueryEndpoint; readonly issuer: JobTokenIssuer; readonly runId: string }
  | { readonly ok: false; readonly status: number; readonly code: string };

const refuse = (status: number, code: string): JobQueryGate => ({ ok: false, status, code });

/**
 * The GET door's gate: everything the POST door checks except the `platform.job_runs` lookup, which a read-only
 * query has nothing to look up (see this file's header). Pure apart from the secrets it is handed, so the door is
 * testable without a database.
 *
 * Order matters: an unknown job is refused before any secret is read or any signature computed, and the endpoint
 * is matched on the JOB rather than on the token, so a valid token for a job with no GET endpoint cannot reach
 * one that has.
 */
export async function gateJobQuery(
  input: JobQueryGateInput,
  deps: {
    readonly endpoints?: Readonly<Record<string, JobQueryEndpoint>>;
    readonly secretFor?: (issuer: JobTokenIssuer) => string | undefined;
  } = {},
): Promise<JobQueryGate> {
  const endpoints = deps.endpoints ?? JOB_QUERY_ENDPOINTS;
  const secretFor = deps.secretFor ?? jobTokenSecretFor;
  const endpoint = endpoints[input.jobName];
  // Not a query endpoint: the same answer the POST door gives a job this release does not declare.
  if (endpoint === undefined || input.jobName !== input.tokenJob) return refuse(404, 'PLATFORM.NOT_FOUND');
  const issuer = peekIssuer(input.token);
  if (issuer === null) return refuse(401, 'PLATFORM.UNAUTHENTICATED');
  if (!endpoint.issuers.includes(issuer)) return refuse(401, 'PLATFORM.UNAUTHENTICATED');
  const secret = secretFor(issuer);
  if (!secret) return refuse(503, 'PLATFORM.DEPENDENCY_UNAVAILABLE');
  const verified = await verifyJobToken({ token: input.token, secret, expectedJob: input.tokenJob, nowSeconds: input.nowSeconds });
  if (!verified.ok || verified.payload.run_id !== input.runIdHeader) return refuse(401, 'PLATFORM.UNAUTHENTICATED');
  return { ok: true, endpoint, issuer, runId: verified.payload.run_id };
}

/** Whether a verified issuer is one that cannot have claimed its own run row (26 §4.4; 35 R-090, 30 §4.6). */
export function issuerClaimsItsOwnRun(issuer: JobTokenIssuer): boolean {
  return issuer === 'ci' || issuer === 'backup';
}

/** The `platform.job_runs.idempotency_key` for such a run: the caller's own run id, prefixed by its issuer. */
export function callerRunKey(issuer: JobTokenIssuer, runId: string): string {
  return `${issuer}:${runId}`;
}

/** The job name as a system actor's job (`<schema>.<verb_noun>`, 00 §6). */
export type JobName = `${SchemaName}.${string}`;
