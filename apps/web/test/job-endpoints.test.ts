/**
 * The CI-token endpoints of `/api/jobs/<job>` (`apps/web/src/server/job-endpoints.ts`): the GET door's gate and
 * the registries behind it (26 §4.4 step 4, §7; 33 §5.4, §7.2; 35 R-090; 36 §3).
 *
 * The case this file exists for: every endpoint 26 §7 triggers with "CI token" was unreachable. `resolveJob`
 * resolves only schedules and flows, so `platform.deploy_guard`, `ops.list_enforcement_tests` and
 * `ops.record_enforcement_tests` answered `PLATFORM.NOT_FOUND`, the route exported no GET at all (so the guard
 * 405'd), and no CI-token POST could pass the `platform.job_runs` check because the caller has no way to create
 * that row. `deploy-production.yml` fails closed on all of it, so no production deploy could pass its own guard.
 * The last test here is the one that fails the moment a CI-callable job loses its door again.
 */
import { describe, expect, test } from 'vitest';
import { NextRequest } from 'next/server';
import { CI_ALLOWED_JOBS, mintJobToken, type JobTokenIssuer } from '@pantheons/platform';
import {
  JOB_COMMAND_ENDPOINTS,
  JOB_QUERY_ENDPOINTS,
  callerRunKey,
  gateJobQuery,
  issuerClaimsItsOwnRun,
  jobCommandEndpoint,
} from '@/server/job-endpoints';
import { resolveJob } from '@/server/job-dispatch';
import { GET, POST } from '../app/api/jobs/[...job]/route';

const SECRET = 'c'.repeat(40);
const NOW = 1_800_000_000;
const RUN = '18273645';
const GUARD = 'platform.deploy_guard';

const secretFor = (issuer: JobTokenIssuer): string | undefined => (issuer === 'ci' ? SECRET : 'j'.repeat(40));

interface GateOver {
  /** The job in the URL path (and, unless `signedJob` says otherwise, the job the token signs). */
  readonly pathJob?: string;
  /** What the token actually signed, when it must differ from the path (a replayed token). */
  readonly signedJob?: string;
  /** A second path segment, so the path is `<job>/<step>`. */
  readonly step?: string;
  readonly issuer?: JobTokenIssuer;
  readonly runIdHeader?: string | null;
  readonly nowSeconds?: number;
  readonly ttlSeconds?: number;
}

async function gate(over: GateOver = {}) {
  const pathJob = over.pathJob ?? GUARD;
  const tokenJob = over.step === undefined ? pathJob : `${pathJob}/${over.step}`;
  const issuer = over.issuer ?? 'ci';
  const token = await mintJobToken({
    job: over.signedJob ?? tokenJob,
    runId: RUN,
    issuer,
    secret: secretFor(issuer) ?? SECRET,
    nowSeconds: NOW,
    ...(over.ttlSeconds === undefined ? {} : { ttlSeconds: over.ttlSeconds }),
  });
  return gateJobQuery(
    {
      jobName: pathJob,
      tokenJob,
      token,
      runIdHeader: over.runIdHeader === undefined ? RUN : over.runIdHeader,
      nowSeconds: over.nowSeconds ?? NOW + 5,
    },
    { secretFor },
  );
}

describe('the GET door (26 §7 "CI token, query")', () => {
  test('a CI token for platform.deploy_guard, with a matching x-run-id, is let through', async () => {
    const result = await gate();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issuer).toBe('ci');
      // The run id is the caller's own GITHUB_RUN_ID, not a platform.job_runs id; nothing looks it up.
      expect(result.runId).toBe(RUN);
      expect(result.endpoint).toBe(JOB_QUERY_ENDPOINTS[GUARD]);
    }
  });

  test('both query endpoints 26 §7 and 33 §7.2 name have a door, and only those', () => {
    expect(Object.keys(JOB_QUERY_ENDPOINTS).sort()).toEqual(['ops.list_enforcement_tests', 'platform.deploy_guard']);
  });

  test('refuses a request with no token at all', async () => {
    const result = await gateJobQuery({ jobName: GUARD, tokenJob: GUARD, token: '', runIdHeader: RUN, nowSeconds: NOW }, { secretFor });
    expect(result).toEqual({ ok: false, status: 401, code: 'PLATFORM.UNAUTHENTICATED' });
  });

  test.each<[string, GateOver]>([
    ['a token signed for another CI job, replayed at this one', { signedJob: 'ops.list_enforcement_tests' }],
    ["an x-run-id that is not the token's run id", { runIdHeader: '99' }],
    ['no x-run-id header', { runIdHeader: null }],
  ])('refuses %s', async (_name, over) => {
    expect(await gate(over)).toEqual({ ok: false, status: 401, code: 'PLATFORM.UNAUTHENTICATED' });
  });

  test('token verification is not weakened: an expired token and a lifetime over 300 s are refused (36 §3)', async () => {
    expect(await gate({ nowSeconds: NOW + 1_000 })).toMatchObject({ ok: false, status: 401 });
    expect(await gate({ ttlSeconds: 600 })).toMatchObject({ ok: false, status: 401 });
  });

  test('a job with no GET endpoint is PLATFORM.NOT_FOUND, like the POST door answers an undeclared job', async () => {
    const result = await gateJobQuery(
      { jobName: 'platform.release_sync', tokenJob: 'platform.release_sync', token: 'v1.x.y', runIdHeader: RUN, nowSeconds: NOW },
      { secretFor },
    );
    expect(result).toEqual({ ok: false, status: 404, code: 'PLATFORM.NOT_FOUND' });
  });

  test('a jobs-issuer token cannot use a CI query door, even though its allow-list permits every job', async () => {
    expect(await gate({ issuer: 'jobs' })).toEqual({ ok: false, status: 401, code: 'PLATFORM.UNAUTHENTICATED' });
  });

  test('without the issuer\'s secret the door is unavailable, never open', async () => {
    const token = await mintJobToken({ job: GUARD, runId: RUN, issuer: 'ci', secret: SECRET, nowSeconds: NOW });
    const result = await gateJobQuery({ jobName: GUARD, tokenJob: GUARD, token, runIdHeader: RUN, nowSeconds: NOW }, { secretFor: () => undefined });
    expect(result).toEqual({ ok: false, status: 503, code: 'PLATFORM.DEPENDENCY_UNAVAILABLE' });
  });

  test('a step path (<job>/<step>) is not a query door: only whole jobs are read-only endpoints', async () => {
    expect(await gate({ step: 'one' })).toEqual({ ok: false, status: 404, code: 'PLATFORM.NOT_FOUND' });
  });
});

/**
 * The route itself. `/api/jobs/[...job]/route.ts` exported only POST, so `GET /api/jobs/platform.deploy_guard`
 * answered 405 and `tooling/ops/src/job-call.ts` exited 1 — the deploy guard step could never pass. These two
 * calls reach the real handlers; both refuse before any database or secret is touched, so they need neither.
 */
describe('the route handler (apps/web/app/api/jobs/[...job]/route.ts)', () => {
  const call = (method: 'GET' | 'POST', job: string) => {
    const request = new NextRequest(`https://app.pantheonsai.com/api/jobs/${job}`, { method });
    const context = { params: Promise.resolve({ job: job.split('/') }) };
    return (method === 'GET' ? GET : POST)(request, context);
  };

  test('GET is exported and reachable: an unsigned request is refused, not 405', async () => {
    const response = await call('GET', GUARD);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ code: 'PLATFORM.UNAUTHENTICATED' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test('POST still refuses an unsigned request the same way', async () => {
    const response = await call('POST', 'ops.record_enforcement_tests');
    expect(response.status).toBe(401);
  });
});

describe('the POST door for CI-token commands (33 §5.3 step 6, §7.2)', () => {
  test('ops.record_enforcement_tests is a CI-only command endpoint', () => {
    const endpoint = jobCommandEndpoint('ops.record_enforcement_tests');
    expect(endpoint?.issuers).toEqual(['ci']);
    expect(endpoint?.command.name).toBe('ops.RecordEnforcementTests');
    // 36 §3: `main.yml` posts `.enforcement/results.json` whole, so the body IS the command's input.
    expect(endpoint?.input({ commitSha: 'a'.repeat(40) })).toEqual({ commitSha: 'a'.repeat(40) });
  });

  test('a declared schedule is never served from this registry (the two doors cannot drift)', () => {
    expect(Object.keys(JOB_COMMAND_ENDPOINTS).filter((job) => resolveJob(job).path !== 'refuse')).toEqual([]);
    expect(jobCommandEndpoint('pay.prepare_pay_run')).toBeUndefined();
  });

  test('only CI and backup callers open their own run row; the dispatcher still claims its slot first', () => {
    expect(issuerClaimsItsOwnRun('ci')).toBe(true);
    expect(issuerClaimsItsOwnRun('backup')).toBe(true);
    expect(issuerClaimsItsOwnRun('jobs')).toBe(false);
    expect(callerRunKey('ci', RUN)).toBe('ci:18273645');
  });
});

/**
 * Every job the CI token may be minted for (35 R-090) must have a door. Two still do not, because their owning
 * module has no command or query for them at all — not a missing declaration, a missing implementation:
 *
 *   - `platform.record_restore_drill`: 26 §7 and 36 §3 specify `RecordRestoreDrill` and its request body;
 *     `restore-drill.yml` already posts to it. 26 implements nothing.
 *   - `content.preflight`: 23 §7 ("CI call per PR", read-only) and 23 §4.1 step 3 specify it, and
 *     `modules/content/src/domain/lint.ts` already declares the shape of what it returns. 23 implements nothing.
 *
 * They are listed here so the gap stays visible, and so implementing either one fails this test until the name is
 * removed from the list.
 */
const NO_IMPLEMENTATION_IN_ITS_MODULE = ['content.preflight', 'platform.record_restore_drill'] as const;

test('platform.ci_allowed_jobs_are_reachable (35 R-090, 26 §7)', () => {
  const unreachable = [...CI_ALLOWED_JOBS].filter(
    (job) => JOB_QUERY_ENDPOINTS[job] === undefined && jobCommandEndpoint(job) === undefined && resolveJob(job).path === 'refuse',
  );
  expect(unreachable.sort()).toEqual([...NO_IMPLEMENTATION_IN_ITS_MODULE].sort());
});
