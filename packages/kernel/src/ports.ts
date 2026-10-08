/**
 * Ports (33 §2.3: the kernel has no I/O; ports are interfaces). Adapters in @pantheons/adapters
 * implement the shared ones; single-consumer ports (for example 17's payout rails, 10's
 * AuthAdminPort) live in the owning module.
 */
import type { Instant } from './time';
import type { Uuid } from './ids/uuid';

/** UUIDv7 source (00 §3.1). */
export interface IdGenerator {
  newId(): Uuid;
}

// ---- Events, jobs and long work (ADR-0020, 26 §8) ------------------------------------------------

/** The five queues of ADR-0020 decision 5, each with its own dead-letter queue. */
export type QueueName = 'domain-events' | 'iam-after-commit' | 'email' | 'webhooks-in' | 'webhooks-out';

/** Cloudflare Queues behind a port. The relay sends event IDs only, never payloads (ADR-0020 decision 2). */
export interface EventBus {
  sendIds(queue: QueueName, ids: readonly string[], options?: { delaySeconds?: number }): Promise<void>;
}

export interface JobRequest {
  /** `<schema>.<verb_noun>` (00 §6). */
  readonly jobName: string;
  readonly idempotencyKey: string;
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly notBefore?: Instant;
}

/** Asks the platform dispatcher to run a registered job (the minute cron owns timing, ADR-0020). */
export interface JobScheduler {
  enqueue(request: JobRequest): Promise<void>;
}

export type DurableProcessState = 'queued' | 'running' | 'paused' | 'waiting' | 'complete' | 'errored' | 'terminated' | 'unknown';

/**
 * Cloudflare Workflows behind a port (26 §4.1 step 10). The instance ID is derived from the event or
 * run ID so a redelivery cannot start a second instance.
 */
export interface DurableProcess {
  start(workflow: string, instanceId: string, params: Readonly<Record<string, unknown>>): Promise<{ instanceId: string; alreadyExisted: boolean }>;
  status(workflow: string, instanceId: string): Promise<DurableProcessState>;
}

// ---- Storage (ADR-0007, ADR-0016) ----------------------------------------------------------------

export interface ObjectHead {
  readonly sizeBytes: number;
  readonly contentType: string | null;
  readonly etag: string | null;
}

/** Private object storage; `StorageAdminPort` (26) is the Supabase implementation (R-072). */
export interface ObjectStore {
  createSignedUploadUrl(bucket: string, path: string, options: { ttlSeconds: number }): Promise<{ url: string; token: string }>;
  createSignedDownloadUrl(bucket: string, path: string, options: { ttlSeconds: number; downloadName?: string }): Promise<string>;
  head(bucket: string, path: string): Promise<ObjectHead | null>;
  read(bucket: string, path: string): Promise<ReadableStream<Uint8Array>>;
  move(bucket: string, fromPath: string, toPath: string): Promise<void>;
  remove(bucket: string, path: string): Promise<void>;
}

/** R2 for archives, the deletion replay log and public assets (26 §8). */
export interface ArchiveStore {
  put(key: string, body: Uint8Array | string, options?: { contentType?: string }): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  list(prefix: string): Promise<readonly string[]>;
}

/** Cloudflare KV: maintenance keys, config version stamps (26 §8). */
export interface EdgeState {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { ttlSeconds?: number }): Promise<void>;
}

/** Workers rate-limit binding for every non-auth policy (26 §8, R-088). */
export interface RateLimitPort {
  limit(policyKey: string, subjectKey: string): Promise<{ allowed: boolean }>;
}

// ---- Keys and signing (ADR-0017, ADR-0018) ------------------------------------------------------

/** KEK families (ADR-0017 decision 2). */
export type KekFamily = 'pii' | 'secrets';

/**
 * AES-KW wrapping of per-value DEKs under a KEK held as a Worker secret. KEK ids look like
 * `kek_pii_v1`. A missing KEK fails closed.
 */
export interface KeyWrapPort {
  activeKekId(family: KekFamily): string;
  wrap(kekId: string, dek: Uint8Array): Promise<Uint8Array>;
  unwrap(kekId: string, wrappedDek: Uint8Array): Promise<Uint8Array>;
}

export type SigningPurpose = 'record' | 'artifact';

/** Ed25519 signatures with the active key of a purpose; verification reads `platform.signing_keys` (ADR-0018). */
export interface ArtifactSigner {
  sign(purpose: SigningPurpose, canonicalPayload: Uint8Array | string): Promise<{ keyRef: string; signature: string }>;
  verify(keyRef: string, canonicalPayload: Uint8Array | string, signature: string): Promise<boolean>;
}

/** HTML → tagged PDF (R-152). */
export interface PdfRenderer {
  render(html: string, options?: { title?: string }): Promise<Uint8Array>;
}

// ---- Outbound providers (02, 26 §8) --------------------------------------------------------------

export interface EmailMessage {
  readonly from: string;
  readonly to: readonly string[];
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly replyTo?: string;
  /** Provider idempotency key = message ID (22 §5.1 DeliverMessage). */
  readonly idempotencyKey: string;
  readonly headers?: Readonly<Record<string, string>>;
}

/** 22's shared email adapter (Resend). */
export interface EmailPort {
  send(message: EmailMessage): Promise<{ providerMessageId: string }>;
}

export interface AnalyticsEvent {
  /** `<surface>.<page_or_component>.<past_tense_verb>` (00 §6). */
  readonly event: string;
  /** Keyed, pseudonymous ID; never an email or name (ADR-0008). */
  readonly distinctId: string;
  readonly occurredAt: Instant;
  readonly properties: Readonly<Record<string, string | number | boolean | null>>;
}

/** PostHog EU, analytics only (ADR-0008, ADR-0029). */
export interface AnalyticsSink {
  capture(events: readonly AnalyticsEvent[]): Promise<void>;
}

/** Better Stack heartbeats (H1–H3, ADR-0030). */
export interface HeartbeatPort {
  ping(heartbeat: string, outcome?: 'ok' | 'fail'): Promise<void>;
}

export type StatusComponentState = 'operational' | 'degraded' | 'downtime' | 'maintenance';

/** Better Stack status page (26 §4.12). */
export interface StatusPort {
  setComponentState(componentId: string, state: StatusComponentState): Promise<void>;
}
