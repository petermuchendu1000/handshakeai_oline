import { describe, expect, test } from 'vitest';
import {
  BetterStackHeartbeat,
  CloudflareQueuesEventBus,
  CloudflareWorkflowsProcess,
  Ed25519ArtifactSigner,
  KvEdgeState,
  PostHogAnalyticsSink,
  ProviderError,
  R2ArchiveStore,
  ResendEmailPort,
  SentryEnvelopeSink,
  WebCryptoKeyWrap,
  WorkersRateLimit,
  createSentryErrorSink,
  parseDsn,
  systemClock,
  webCryptoIds,
  type FetchLike,
} from '../src/index';

function fakeFetch(status = 200, body: unknown = {}): { fetch: FetchLike; calls: { url: string; init: { method?: string; headers?: Record<string, string>; body?: string } | undefined }[] } {
  const calls: { url: string; init: { method?: string; headers?: Record<string, string>; body?: string } | undefined }[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
    },
  };
}

describe('Cloudflare adapters', () => {
  test('queues send event IDs only, in batches of at most 100', async () => {
    const batches: unknown[][] = [];
    const bus = new CloudflareQueuesEventBus({ 'domain-events': { sendBatch: async (m) => void batches.push([...m]) } });
    await bus.sendIds('domain-events', Array.from({ length: 205 }, (_, i) => `e${i}`));
    expect(batches.map((b) => b.length)).toEqual([100, 100, 5]);
    expect(batches[0]?.[0]).toEqual({ body: 'e0' });
    await expect(bus.sendIds('email', ['x'])).rejects.toThrow(/No queue binding/);
  });

  test('workflow instances are created once per instance ID', async () => {
    const created = new Set<string>();
    const binding = {
      create: async ({ id }: { id?: string }) => (created.add(id ?? ''), { id: id ?? '', status: async () => ({ status: 'queued' }) }),
      get: async (id: string) => {
        if (!created.has(id)) throw new Error('not found');
        return { id, status: async () => ({ status: 'running' }) };
      },
    };
    const wf = new CloudflareWorkflowsProcess({ PayRunWorkflow: binding });
    expect(await wf.start('PayRunWorkflow', 'run_1', {})).toEqual({ instanceId: 'run_1', alreadyExisted: false });
    expect(await wf.start('PayRunWorkflow', 'run_1', {})).toEqual({ instanceId: 'run_1', alreadyExisted: true });
    expect(await wf.status('PayRunWorkflow', 'run_1')).toBe('running');
    expect(await wf.status('PayRunWorkflow', 'run_2')).toBe('unknown');
  });

  test('KV TTLs respect the 60 s minimum; unknown rate-limit policies fail closed; R2 lists every page', async () => {
    const puts: unknown[] = [];
    const kv = new KvEdgeState({ get: async () => 'v', put: async (k, v, o) => void puts.push([k, v, o]) });
    await kv.put('maintenance:app', '1', { ttlSeconds: 5 });
    expect(puts[0]).toEqual(['maintenance:app', '1', { expirationTtl: 60 }]);
    const rl = new WorkersRateLimit({ 'auth.sign_in': { limit: async () => ({ success: true }) } });
    expect(await rl.limit('auth.sign_in', 'ip')).toEqual({ allowed: true });
    expect(await rl.limit('unknown', 'ip')).toEqual({ allowed: false });
    const pages = [{ objects: [{ key: 'a' }], truncated: true, cursor: 'c' }, { objects: [{ key: 'b' }], truncated: false }];
    const r2 = new R2ArchiveStore({ put: async () => undefined, get: async () => null, list: async () => pages.shift() ?? { objects: [], truncated: false } });
    expect(await r2.list('outbox/')).toEqual(['a', 'b']);
  });
});

describe('provider adapters', () => {
  test('Resend: POST /emails with bearer auth and Idempotency-Key = message ID', async () => {
    const f = fakeFetch(200, { id: 'msg-1' });
    const email = new ResendEmailPort('re_test', f.fetch);
    const result = await email.send({ from: 'Pantheons <no-reply@pantheonsai.com>', to: ['p@example.test'], subject: 's', html: '<p>h</p>', text: 'h', idempotencyKey: 'msg_01J9' });
    expect(result).toEqual({ providerMessageId: 'msg-1' });
    expect(f.calls[0]?.url).toBe('https://api.resend.com/emails');
    expect(f.calls[0]?.init?.headers?.['Idempotency-Key']).toBe('msg_01J9');
    expect(f.calls[0]?.init?.headers?.['Authorization']).toBe('Bearer re_test');
    await expect(new ResendEmailPort('k', fakeFetch(429).fetch).send({ from: 'a', to: ['b'], subject: 's', html: 'h', text: 't', idempotencyKey: 'i' })).rejects.toSatisfy((e: unknown) => e instanceof ProviderError && e.retryable);
  });

  test('PostHog: EU batch endpoint, distinct_id inside properties', async () => {
    const f = fakeFetch();
    await new PostHogAnalyticsSink('phc_test', f.fetch).capture([{ event: 'app.statement.downloaded', distinctId: 'k1', occurredAt: '2026-10-16T09:00:00.000Z' as never, properties: { page_id: 'E-30' } }]);
    expect(f.calls[0]?.url).toBe('https://eu.i.posthog.com/batch/');
    expect(JSON.parse(f.calls[0]?.init?.body ?? '{}')).toEqual({ api_key: 'phc_test', batch: [{ event: 'app.statement.downloaded', timestamp: '2026-10-16T09:00:00.000Z', properties: { page_id: 'E-30', distinct_id: 'k1' } }] });
  });

  test('Better Stack: heartbeat URL, /fail for failures, unknown heartbeat throws', async () => {
    const f = fakeFetch();
    const hb = new BetterStackHeartbeat({ H1: 'tok1' }, f.fetch);
    await hb.ping('H1');
    await hb.ping('H1', 'fail');
    expect(f.calls.map((c) => c.url)).toEqual(['https://incidents.betterstack.com/api/v1/heartbeat/tok1', 'https://incidents.betterstack.com/api/v1/heartbeat/tok1/fail']);
    await expect(hb.ping('H9')).rejects.toThrow();
  });

  test('Sentry: no DSN means no sink; envelopes carry only the report', async () => {
    expect(createSentryErrorSink(undefined, { newEventId: () => 'e', now: () => 'n' })).toBeNull();
    const dsn = parseDsn('https://abc123@o1.ingest.de.sentry.io/4507');
    expect(dsn.envelopeUrl).toBe('https://o1.ingest.de.sentry.io/api/4507/envelope/');
    const f = fakeFetch();
    const sink = new SentryEnvelopeSink(dsn, () => '0'.repeat(32), () => '2026-10-16T09:00:00.000Z', f.fetch);
    await sink.send({ fingerprint: ['PAY.INTERNAL', '/'], level: 'error', tags: { correlation_id: 'c' }, user: { id: 'usr_x' }, exception: { type: 'PAY.INTERNAL', value: 'ERR-7F3KQA' }, environment: 'production', release: 'abc', traceId: 'a'.repeat(32) });
    const lines = (f.calls[0]?.init?.body ?? '').split('\n');
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[1] ?? '{}')).toEqual({ type: 'event', content_type: 'application/json' });
    expect(JSON.parse(lines[2] ?? '{}').user).toEqual({ id: 'usr_x' });
    expect(f.calls[0]?.init?.headers?.['X-Sentry-Auth']).toContain('sentry_key=abc123');
    expect(() => parseDsn('not a dsn')).toThrow();
  });
});

describe('runtime adapters', () => {
  test('system clock and UUIDv7 IDs', () => {
    expect(systemClock.now()).toMatch(/Z$/);
    expect(webCryptoIds.newId()[14]).toBe('7');
  });

  test('AES-KW wraps under the newest KEK version and fails closed without one (ADR-0017)', async () => {
    const key = (n: number): string => btoa(String.fromCharCode(...new Uint8Array(32).fill(n)));
    const kw = new WebCryptoKeyWrap({ KEK_PII_V1: key(1), KEK_PII_V2: key(2), OTHER: 'x' });
    expect(kw.activeKekId('pii')).toBe('kek_pii_v2');
    expect(() => kw.activeKekId('secrets')).toThrow(/fails closed/);
    const dek = globalThis.crypto.getRandomValues(new Uint8Array(32));
    expect(await kw.unwrap('kek_pii_v2', await kw.wrap('kek_pii_v2', dek))).toEqual(dek);
    expect(() => new WebCryptoKeyWrap({ KEK_PII_V1: btoa('short') })).toThrow(/256-bit/);
  });

  test('Ed25519 signatures verify against the registered public key only (ADR-0018)', async () => {
    const pair = (await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as { privateKey: Parameters<typeof globalThis.crypto.subtle.exportKey>[1]; publicKey: Parameters<typeof globalThis.crypto.subtle.exportKey>[1] };
    const b64 = (buf: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(buf)));
    const pkcs8 = b64((await globalThis.crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
    const pub = b64((await globalThis.crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    const signer = new Ed25519ArtifactSigner({ active: () => ({ keyRef: 'rec-2026-1', pkcs8Base64: pkcs8 }), publicKey: async (ref) => (ref === 'rec-2026-1' ? pub : null) });
    const { keyRef, signature } = await signer.sign('record', 'R7K-2QM-9XD');
    expect(keyRef).toBe('rec-2026-1');
    expect(await signer.verify(keyRef, 'R7K-2QM-9XD', signature)).toBe(true);
    expect(await signer.verify(keyRef, 'R7K-2QM-9XE', signature)).toBe(false);
    expect(await signer.verify('unknown', 'R7K-2QM-9XD', signature)).toBe(false);
  });
});
