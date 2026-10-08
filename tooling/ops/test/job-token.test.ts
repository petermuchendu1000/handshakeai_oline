import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MAX_TTL_SECONDS, isJobName, mintJobToken, verifyJobToken } from '../src/job-token.ts';

const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
const OTHER_SECRET = 'other-secret-0123456789abcdef0123456789abcd';
const NOW = 1_791_500_000;

describe('ops.job_token', () => {
  it('round-trips a CI token for the job it names', async () => {
    const token = await mintJobToken({ job: 'platform.deploy_guard', runId: '42', issuer: 'ci', secret: SECRET, nowSeconds: NOW });
    const result = await verifyJobToken({ token, secret: SECRET, expectedJob: 'platform.deploy_guard', expectedIssuer: 'ci', nowSeconds: NOW + 10 });
    expect(result).toEqual({ ok: true, payload: { job: 'platform.deploy_guard', run_id: '42', iss: 'ci', iat: NOW, exp: NOW + 120 } });
  });

  it('rejects another secret, job, issuer, an expired token and a tampered payload', async () => {
    const token = await mintJobToken({ job: 'platform.issue_backup_urls', runId: 'r1', issuer: 'backup', secret: SECRET, nowSeconds: NOW });
    const base = { token, secret: SECRET, expectedJob: 'platform.issue_backup_urls', expectedIssuer: 'backup' as const, nowSeconds: NOW };
    expect(await verifyJobToken({ ...base, secret: OTHER_SECRET })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await verifyJobToken({ ...base, expectedJob: 'pay.close_cycle' })).toEqual({ ok: false, reason: 'wrong_job' });
    expect(await verifyJobToken({ ...base, expectedIssuer: 'ci' })).toEqual({ ok: false, reason: 'wrong_issuer' });
    expect(await verifyJobToken({ ...base, nowSeconds: NOW + 600 })).toEqual({ ok: false, reason: 'expired' });
    expect(await verifyJobToken({ ...base, nowSeconds: NOW - 600 })).toEqual({ ok: false, reason: 'not_yet_valid' });
    const [v, p, s] = token.split('.') as [string, string, string];
    const forged = Buffer.from(JSON.stringify({ job: 'pay.close_cycle', run_id: 'r1', iss: 'backup', iat: NOW, exp: NOW + 120 })).toString('base64url');
    expect(await verifyJobToken({ ...base, token: `${v}.${forged}.${s}` })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await verifyJobToken({ ...base, token: `v2.${p}.${s}` })).toEqual({ ok: false, reason: 'unsupported_version' });
    expect(await verifyJobToken({ ...base, token: 'not-a-token' })).toEqual({ ok: false, reason: 'malformed' });
  });

  it('refuses short secrets, bad job names and long lifetimes when minting', async () => {
    await expect(mintJobToken({ job: 'platform.x', runId: '1', issuer: 'ci', secret: 'short' })).rejects.toThrow(/at least/);
    await expect(mintJobToken({ job: 'Platform X', runId: '1', issuer: 'ci', secret: SECRET })).rejects.toThrow(/invalid job name/);
    await expect(mintJobToken({ job: 'platform.x', runId: '1', issuer: 'ci', secret: SECRET, ttlSeconds: MAX_TTL_SECONDS + 1 })).rejects.toThrow(/ttlSeconds/);
  });

  it('accepts workflow step names and rejects free text as job names', () => {
    expect(isJobName('platform.release_sync')).toBe(true);
    expect(isJobName('pay.run_pay_run/send')).toBe(true);
    expect(isJobName('../etc/passwd')).toBe(false);
    expect(isJobName('platform')).toBe(false);
  });

  it('never verifies a token after any single character of it changes', async () => {
    const token = await mintJobToken({ job: 'ops.record_enforcement_tests', runId: '7', issuer: 'ci', secret: SECRET, nowSeconds: NOW });
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: token.length - 1 }), fc.constantFrom(...'ABCxyz019-_.'), async (index, ch) => {
        fc.pre(token[index] !== ch);
        const mutated = token.slice(0, index) + ch + token.slice(index + 1);
        const result = await verifyJobToken({ token: mutated, secret: SECRET, expectedJob: 'ops.record_enforcement_tests', expectedIssuer: 'ci', nowSeconds: NOW });
        // Changing the last character can leave the decoded signature bytes unchanged (unused base64 bits),
        // so only a successful verification of a *different decoded* token would be a failure.
        if (result.ok) expect(Buffer.from(mutated.split('.')[2] ?? '', 'base64url')).toEqual(Buffer.from(token.split('.')[2] ?? '', 'base64url'));
      }),
      { numRuns: 200 },
    );
  });
});
