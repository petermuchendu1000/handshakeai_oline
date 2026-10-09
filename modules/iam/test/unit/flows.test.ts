/**
 * Flow-level controls with fake ports (L1): the provider is called the same way for every address
 * (iam.sign_in_enumeration_safe, app side), raw values never reach a command, and the Send Email Hook refuses an
 * unsigned body before reading it.
 */
import { instantFromEpochMs, ok, type AnyQueryDescriptor, type CommandDefinition } from '@pantheons/kernel';
import { FakeEmailPort } from '@pantheons/testing';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { handleSendEmailHook } from '../../src/flows/auth-email';
import type { IamRuntime } from '../../src/flows/runtime';
import { startSignIn } from '../../src/flows/sign-in';
import { signStandardWebhook } from '../../src/domain/standard-webhooks';

function runtime(overrides: Partial<IamRuntime> = {}) {
  const calls: { kind: string; name: string; input: unknown }[] = [];
  const otpRequests: string[] = [];
  const rt: IamRuntime = {
    clock: { now: () => instantFromEpochMs(1_800_000_000_000) },
    random: { bytes: (n) => new Uint8Array(n) },
    hasher: { hash: async (purpose, value) => `${purpose}:${value}`.padEnd(64, '0').slice(0, 64).replace(/[^0-9a-f]/g, 'a') },
    auth: {
      requestEmailOtp: async (email: string) => (otpRequests.push(email), { ok: true, value: undefined }),
    } as unknown as IamRuntime['auth'],
    authAdmin: {} as IamRuntime['authAdmin'],
    tokens: { verify: async () => null },
    botCheck: { verify: async () => 'unavailable' },
    email: new FakeEmailPort(),
    emailFrom: 'no-reply@mail.pantheonsai.com',
    command: async <TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, _actor: unknown, input: z.input<TIn>) => {
      calls.push({ kind: 'command', name: definition.name, input });
      return ok({ attemptId: '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55', emailMasked: 'x', expiresAt: '2026-10-16T09:15:00.000Z' } as TOut);
    },
    query: async <D extends AnyQueryDescriptor>(descriptor: D) => {
      calls.push({ kind: 'query', name: descriptor.name, input: null });
      return { ok: false, error: { code: 'COMMS.QUERY_NOT_REGISTERED', category: 'internal', messageKey: '', refCode: 'ERR-AAAAAA' } } as never;
    },
    ...overrides,
  };
  return { rt, calls, otpRequests };
}

const req = { correlationId: '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e56', host: 'app' as const, origin: 'http://app.localhost:3000', ip: '203.0.113.9', userAgent: null };

describe('startSignIn', () => {
  test('iam.sign_in_enumeration_safe (app side): same calls for any address; the command never sees the raw email or IP', async () => {
    const a = runtime();
    const b = runtime();
    await startSignIn(a.rt, req, { email: 'known@example.test', nextPath: null, botToken: null, browserNonce: 'n1' });
    await startSignIn(b.rt, req, { email: 'unknown@example.test', nextPath: null, botToken: null, browserNonce: 'n1' });
    expect(a.calls.map((c) => c.name)).toEqual(b.calls.map((c) => c.name));
    expect(a.otpRequests).toHaveLength(1);
    expect(b.otpRequests).toHaveLength(1);
    const input = JSON.stringify(a.calls[0]?.input);
    expect(input).not.toContain('known@example.test');
    expect(input).not.toContain('203.0.113.9');
  });

  test('an invalid address is refused before any command or provider call', async () => {
    const r = runtime();
    const result = await startSignIn(r.rt, req, { email: 'nope', nextPath: null, botToken: null, browserNonce: 'n' });
    expect(!result.ok && result.error.code).toBe('IAM.INVALID_EMAIL');
    expect(r.calls).toHaveLength(0);
    expect(r.otpRequests).toHaveLength(0);
  });
});

describe('handleSendEmailHook', () => {
  const secret = `v1,whsec_${Buffer.from('k'.repeat(32)).toString('base64')}`;
  const body = JSON.stringify({
    user: { id: '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e57', email: 'person@example.test' },
    email_data: { token: '123456', token_hash: 'abc', redirect_to: 'http://app.localhost:3000/api/auth/confirm?attempt=0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e58', email_action_type: 'magiclink' },
  });

  test('refuses an unsigned or tampered request (00 §14: verify before parsing)', async () => {
    const r = runtime();
    const outcome = await handleSendEmailHook(r.rt, { secret, headers: { id: 'm', timestamp: '1800000000', signature: 'v1,bad' }, body, correlationId: req.correlationId, validMinutes: 15 });
    expect(outcome.status).toBe(401);
    expect((r.rt.email as FakeEmailPort).sent).toHaveLength(0);
  });

  test('sends the code and our confirm link with the fallback template, then records iam.auth_email.sent without the token', async () => {
    const r = runtime();
    const signature = await signStandardWebhook(secret, 'msg_9', 1_800_000_000, body);
    const outcome = await handleSendEmailHook(r.rt, { secret, headers: { id: 'msg_9', timestamp: '1800000000', signature }, body, correlationId: req.correlationId, validMinutes: 15 });
    expect(outcome).toEqual({ status: 200, fallbackTemplate: true, recorded: true });
    const sent = (r.rt.email as FakeEmailPort).sent[0];
    expect(sent?.text).toContain('123456');
    expect(sent?.text).toContain('/api/auth/confirm?attempt=0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e58&token_hash=abc&type=magiclink');
    expect(sent?.idempotencyKey).toBe('msg_9');
    const recorded = r.calls.find((c) => c.name === 'iam.RecordAuthEmailSent');
    expect(JSON.stringify(recorded?.input)).not.toContain('123456');
  });
});
