/** Job tokens for /api/jobs (26 §4.4 step 4; 36 §3 encoding; 35 R-090 CI allow-list). */
import { describe, expect, test } from 'vitest';
import { mintTickToken } from '../../../../apps/jobs/src/dispatch';
import { mintJobToken, peekIssuer, verifyJobToken } from '../../src/domain/job-token';

const SECRET = 'j'.repeat(40);
const NOW = 1_800_000_000;

describe('platform job tokens', () => {
  test('a minted token verifies for its job and run', async () => {
    const token = await mintJobToken({ job: 'iam.expire_grants', runId: 'run-1', issuer: 'jobs', secret: SECRET, nowSeconds: NOW });
    expect(peekIssuer(token)).toBe('jobs');
    const v = await verifyJobToken({ token, secret: SECRET, expectedJob: 'iam.expire_grants', nowSeconds: NOW + 10 });
    expect(v.ok && v.payload.run_id).toBe('run-1');
  });

  test.each([
    ['wrong secret', { secret: 'x'.repeat(40) }, 'bad_signature'],
    ['other job', { expectedJob: 'pay.prepare_pay_run' }, 'wrong_job'],
    ['expired', { nowSeconds: NOW + 400 }, 'expired'],
    ['from the future', { nowSeconds: NOW - 100 }, 'not_yet_valid'],
  ])('refuses: %s', async (_name, change, reason) => {
    const token = await mintJobToken({ job: 'iam.expire_grants', runId: 'run-1', issuer: 'jobs', secret: SECRET, nowSeconds: NOW });
    const v = await verifyJobToken({ token, secret: SECRET, expectedJob: 'iam.expire_grants', nowSeconds: NOW, ...change });
    expect(!v.ok && v.reason).toBe(reason);
  });

  test('platform.ci_token_never_reaches_money_jobs (R-090): CI tokens only for the allow-list', async () => {
    const ci = await mintJobToken({ job: 'pay.prepare_pay_run', runId: 'r', issuer: 'ci', secret: SECRET, nowSeconds: NOW });
    const v = await verifyJobToken({ token: ci, secret: SECRET, expectedJob: 'pay.prepare_pay_run', nowSeconds: NOW });
    expect(!v.ok && v.reason).toBe('issuer_not_allowed');
    const allowed = await mintJobToken({ job: 'ops.record_enforcement_tests', runId: 'r', issuer: 'ci', secret: SECRET, nowSeconds: NOW });
    expect((await verifyJobToken({ token: allowed, secret: SECRET, expectedJob: 'ops.record_enforcement_tests', nowSeconds: NOW })).ok).toBe(true);
  });

  test('tampered payloads and lifetimes over 300 s are refused', async () => {
    const token = await mintJobToken({ job: 'iam.expire_grants', runId: 'r', issuer: 'jobs', secret: SECRET, nowSeconds: NOW, ttlSeconds: 600 });
    expect((await verifyJobToken({ token, secret: SECRET, expectedJob: 'iam.expire_grants', nowSeconds: NOW })).ok).toBe(false);
    const good = await mintJobToken({ job: 'iam.expire_grants', runId: 'r', issuer: 'jobs', secret: SECRET, nowSeconds: NOW });
    const [v, , sig] = good.split('.');
    const forged = `${v}.${Buffer.from(JSON.stringify({ job: 'iam.expire_grants', run_id: 'other', iss: 'jobs', iat: NOW, exp: NOW + 60 })).toString('base64url')}.${sig}`;
    const r = await verifyJobToken({ token: forged, secret: SECRET, expectedJob: 'iam.expire_grants', nowSeconds: NOW });
    expect(!r.ok && r.reason).toBe('bad_signature');
  });
});

/**
 * The jobs Worker mints tick tokens with its OWN copy of this encoding (it must not pull in the module's
 * database dependencies), and this module verifies them. Two implementations of one wire format, in two
 * packages, with nothing between them — so the round trip is the only thing that keeps them honest.
 *
 * It did not, once: `mintTickToken` emitted `v1.<issuer>.<payload>.<sig>`, four parts, while `verifyJobToken`
 * and 36 §3 both specify three with the issuer INSIDE the payload. `peekIssuer` read part 1 as the payload,
 * decoded the literal `jobs` and answered null, so `/api/dispatch` refused every tick the Cron Trigger fired
 * with PLATFORM.UNAUTHENTICATED and the minute dispatcher could not authenticate at all. Nothing caught it,
 * because each side was self-consistent and neither was tested against the other.
 */
describe('the jobs Worker mint against this verifier', () => {
  const DISPATCH_JOB = 'platform.dispatch_due_jobs';
  const RUN_ID = '11111111-2222-3333-4444-555555555555';

  test('a tick token minted in the Worker verifies here', async () => {
    const token = await mintTickToken({ job: DISPATCH_JOB, runId: RUN_ID, secret: SECRET, nowSeconds: NOW });
    // 36 §3: `v1.<payload b64url>.<hmac b64url>` — the issuer lives in the payload, not in a segment of its own.
    expect(token.split('.')).toHaveLength(3);
    expect(peekIssuer(token)).toBe('jobs');
    const v = await verifyJobToken({ token, secret: SECRET, expectedJob: DISPATCH_JOB, nowSeconds: NOW + 10 });
    expect(v.ok, JSON.stringify(v)).toBe(true);
    if (v.ok) expect(v.payload.run_id).toBe(RUN_ID);
  });

  test('the two mints agree byte for byte', async () => {
    const fromWorker = await mintTickToken({ job: DISPATCH_JOB, runId: RUN_ID, secret: SECRET, nowSeconds: NOW });
    const fromModule = await mintJobToken({ job: DISPATCH_JOB, runId: RUN_ID, issuer: 'jobs', secret: SECRET, nowSeconds: NOW });
    expect(fromWorker).toBe(fromModule);
  });
});
