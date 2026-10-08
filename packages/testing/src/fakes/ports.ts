/**
 * Fakes for the shared ports (kernel ports.ts). Each records what it was asked to do.
 */
import type {
  AnalyticsEvent,
  AnalyticsSink,
  ArchiveStore,
  ArtifactSigner,
  DurableProcess,
  DurableProcessState,
  EdgeState,
  EmailMessage,
  EmailPort,
  HeartbeatPort,
  JobRequest,
  JobScheduler,
  KekFamily,
  KeyWrapPort,
  ObjectHead,
  ObjectStore,
  RateLimitPort,
  SigningPurpose,
} from '@pantheons/kernel';

export class InMemoryJobScheduler implements JobScheduler {
  readonly requests: JobRequest[] = [];
  async enqueue(request: JobRequest): Promise<void> {
    if (!this.requests.some((r) => r.jobName === request.jobName && r.idempotencyKey === request.idempotencyKey)) this.requests.push(request);
  }
}

/** Instance IDs are idempotent, as Cloudflare Workflows' are (26 §4.1 step 10). */
export class FakeDurableProcess implements DurableProcess {
  readonly instances = new Map<string, { params: Readonly<Record<string, unknown>>; state: DurableProcessState }>();
  async start(workflow: string, instanceId: string, params: Readonly<Record<string, unknown>>) {
    const key = `${workflow}:${instanceId}`;
    const alreadyExisted = this.instances.has(key);
    if (!alreadyExisted) this.instances.set(key, { params, state: 'queued' });
    return { instanceId, alreadyExisted };
  }
  async status(workflow: string, instanceId: string): Promise<DurableProcessState> {
    return this.instances.get(`${workflow}:${instanceId}`)?.state ?? 'unknown';
  }
}

export class InMemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string | null }>();
  readonly #key = (bucket: string, path: string): string => `${bucket}/${path}`;
  put(bucket: string, path: string, body: Uint8Array, contentType: string | null = null): void {
    this.objects.set(this.#key(bucket, path), { body, contentType });
  }
  async createSignedUploadUrl(bucket: string, path: string, options: { ttlSeconds: number }) {
    return { url: `memory://upload/${this.#key(bucket, path)}?ttl=${options.ttlSeconds}`, token: `token:${this.#key(bucket, path)}` };
  }
  async createSignedDownloadUrl(bucket: string, path: string, options: { ttlSeconds: number }) {
    return `memory://download/${this.#key(bucket, path)}?ttl=${options.ttlSeconds}`;
  }
  async head(bucket: string, path: string): Promise<ObjectHead | null> {
    const o = this.objects.get(this.#key(bucket, path));
    return o ? { sizeBytes: o.body.byteLength, contentType: o.contentType, etag: null } : null;
  }
  async read(bucket: string, path: string): Promise<ReadableStream<Uint8Array>> {
    const o = this.objects.get(this.#key(bucket, path));
    if (!o) throw new Error(`No object ${bucket}/${path}`);
    const body = o.body;
    return new ReadableStream({ start: (c) => (c.enqueue(body), c.close()) });
  }
  async move(bucket: string, fromPath: string, toPath: string): Promise<void> {
    const o = this.objects.get(this.#key(bucket, fromPath));
    if (!o) throw new Error(`No object ${bucket}/${fromPath}`);
    this.objects.delete(this.#key(bucket, fromPath));
    this.objects.set(this.#key(bucket, toPath), o);
  }
  async remove(bucket: string, path: string): Promise<void> {
    this.objects.delete(this.#key(bucket, path));
  }
}

export class InMemoryArchiveStore implements ArchiveStore {
  readonly objects = new Map<string, Uint8Array>();
  async put(key: string, body: Uint8Array | string): Promise<void> {
    this.objects.set(key, typeof body === 'string' ? new TextEncoder().encode(body) : body);
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
  async list(prefix: string) {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

export class InMemoryEdgeState implements EdgeState {
  readonly values = new Map<string, string>();
  async get(key: string) {
    return this.values.get(key) ?? null;
  }
  async put(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

/** Allows `limit` calls per (policy, subject), then denies. */
export class FakeRateLimit implements RateLimitPort {
  readonly #counts = new Map<string, number>();
  constructor(readonly limitPerKey = Number.POSITIVE_INFINITY) {}
  async limit(policyKey: string, subjectKey: string) {
    const key = `${policyKey}:${subjectKey}`;
    const n = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, n);
    return { allowed: n <= this.limitPerKey };
  }
}

/** Real AES-KW through WebCrypto with test KEKs, so envelope code runs unchanged (ADR-0017). */
export class FakeKeyWrap implements KeyWrapPort {
  readonly #keks = new Map<string, Uint8Array>();
  constructor(keks: Readonly<Record<string, Uint8Array>> = { kek_pii_v1: new Uint8Array(32).fill(1), kek_secrets_v1: new Uint8Array(32).fill(2) }) {
    for (const [id, key] of Object.entries(keks)) this.#keks.set(id, key);
  }
  activeKekId(family: KekFamily): string {
    const ids = [...this.#keks.keys()].filter((k) => k.startsWith(`kek_${family}_v`)).sort();
    const id = ids.at(-1);
    if (!id) throw new Error(`No KEK for family ${family}`);
    return id;
  }
  async #key(kekId: string, usage: 'wrapKey' | 'unwrapKey'): Promise<Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>> {
    const raw = this.#keks.get(kekId);
    if (!raw) throw new Error(`KEK ${kekId} missing (fails closed)`);
    return globalThis.crypto.subtle.importKey('raw', raw, 'AES-KW', false, [usage]);
  }
  async wrap(kekId: string, dek: Uint8Array): Promise<Uint8Array> {
    const kek = await this.#key(kekId, 'wrapKey');
    const key = await globalThis.crypto.subtle.importKey('raw', dek, 'AES-GCM', true, ['encrypt']);
    return new Uint8Array(await globalThis.crypto.subtle.wrapKey('raw', key, kek, 'AES-KW'));
  }
  async unwrap(kekId: string, wrapped: Uint8Array): Promise<Uint8Array> {
    const kek = await this.#key(kekId, 'unwrapKey');
    const key = await globalThis.crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', 'AES-GCM', true, ['encrypt']);
    return new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', key));
  }
}

/** Deterministic stand-in: the "signature" is the key ref plus the payload length, verifiable only here. */
export class FakeArtifactSigner implements ArtifactSigner {
  readonly signed: { purpose: SigningPurpose; payload: string }[] = [];
  async sign(purpose: SigningPurpose, payload: Uint8Array | string) {
    const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
    this.signed.push({ purpose, payload: text });
    return { keyRef: `test-${purpose}-1`, signature: `fake:${purpose}:${text.length}` };
  }
  async verify(keyRef: string, payload: Uint8Array | string, signature: string) {
    const length = typeof payload === 'string' ? payload.length : new TextDecoder().decode(payload).length;
    return signature === `fake:${keyRef.split('-')[1]}:${length}`;
  }
}

export class FakeEmailPort implements EmailPort {
  readonly sent: EmailMessage[] = [];
  async send(message: EmailMessage) {
    const existing = this.sent.findIndex((m) => m.idempotencyKey === message.idempotencyKey);
    if (existing < 0) this.sent.push(message);
    return { providerMessageId: `fake-${message.idempotencyKey}` };
  }
}

export class FakeAnalyticsSink implements AnalyticsSink {
  readonly events: AnalyticsEvent[] = [];
  async capture(events: readonly AnalyticsEvent[]): Promise<void> {
    this.events.push(...events);
  }
}

export class FakeHeartbeat implements HeartbeatPort {
  readonly pings: { heartbeat: string; outcome: 'ok' | 'fail' }[] = [];
  async ping(heartbeat: string, outcome: 'ok' | 'fail' = 'ok'): Promise<void> {
    this.pings.push({ heartbeat, outcome });
  }
}
