/**
 * Job tokens for `/api/jobs/<job>` (26 §4.4 step 4, 30 §6.2, 35 R-090). Encoding per 36 §3:
 *
 *   token   = "v1." + b64url(payloadJson) + "." + b64url(HMAC-SHA256(secret, "v1." + b64url(payloadJson)))
 *   payload = { job, run_id, iss, iat, exp }   (seconds since the epoch)
 *
 * The minting side is `tooling/ops/src/job-token.ts` (`@pantheons/ops-scripts/job-token`); this is the
 * verifying side owned by 26. Pure apart from WebCrypto, which is deterministic for a given key and message.
 * The issuer selects the secret and the allow-list: `jobs` (any registered job), `ci` (CI_ALLOWED_JOBS only, never
 * pay, standing or retention jobs) and `backup` (`platform.issue_backup_urls` only).
 */
export const JOB_TOKEN_VERSION = 'v1';
export const JOB_TOKEN_MAX_TTL_SECONDS = 300;
export const JOB_TOKEN_CLOCK_SKEW_SECONDS = 30;
export const JOB_TOKEN_MIN_SECRET_LENGTH = 32;

export type JobTokenIssuer = 'jobs' | 'ci' | 'backup';

/** 35 R-090 and 26 §4.4 step 4; integration round 2 adds the backup job for its own issuer. */
export const CI_ALLOWED_JOBS: ReadonlySet<string> = new Set([
  'content.preflight',
  'ops.list_enforcement_tests',
  'ops.record_enforcement_tests',
  'platform.release_preflight',
  'platform.release_sync',
  'platform.deploy_guard',
  'platform.record_restore_drill',
]);
export const BACKUP_ALLOWED_JOBS: ReadonlySet<string> = new Set(['platform.issue_backup_urls']);

export interface JobTokenPayload {
  readonly job: string;
  readonly run_id: string;
  readonly iss: JobTokenIssuer;
  readonly iat: number;
  readonly exp: number;
}

export type JobTokenFailure =
  | 'malformed'
  | 'unsupported_version'
  | 'bad_signature'
  | 'expired'
  | 'not_yet_valid'
  | 'ttl_too_long'
  | 'wrong_job'
  | 'issuer_not_allowed';

export type JobTokenVerification = { readonly ok: true; readonly payload: JobTokenPayload } | { readonly ok: false; readonly reason: JobTokenFailure };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export async function hmacSha256(secret: string | Uint8Array<ArrayBuffer>, message: string): Promise<Uint8Array<ArrayBuffer>> {
  const keyBytes = typeof secret === 'string' ? encoder.encode(secret) : secret;
  const key = await globalThis.crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Whether an issuer may call a job at all (before any signature work). */
export function issuerMayCall(issuer: JobTokenIssuer, job: string): boolean {
  if (issuer === 'ci') return CI_ALLOWED_JOBS.has(job);
  if (issuer === 'backup') return BACKUP_ALLOWED_JOBS.has(job);
  return true;
}

function parsePayload(bytes: Uint8Array): JobTokenPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { job, run_id: runId, iss, iat, exp } = value as Record<string, unknown>;
  if (typeof job !== 'string' || typeof runId !== 'string' || runId.length === 0) return null;
  if (iss !== 'jobs' && iss !== 'ci' && iss !== 'backup') return null;
  if (!Number.isInteger(iat) || !Number.isInteger(exp)) return null;
  return { job, run_id: runId, iss, iat: iat as number, exp: exp as number };
}

/** Reads the issuer without trusting it, so the caller can pick the secret; the signature check follows. */
export function peekIssuer(token: string): JobTokenIssuer | null {
  const part = token.split('.')[1];
  const bytes = part === undefined ? null : base64UrlDecode(part);
  return bytes === null ? null : (parsePayload(bytes)?.iss ?? null);
}

export async function verifyJobToken(options: {
  readonly token: string;
  readonly secret: string;
  readonly expectedJob: string;
  readonly nowSeconds: number;
}): Promise<JobTokenVerification> {
  if (options.secret.length < JOB_TOKEN_MIN_SECRET_LENGTH) throw new Error('job token secret is shorter than 32 characters');
  const parts = options.token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  const [version, payloadPart, signaturePart] = parts as [string, string, string];
  if (version !== JOB_TOKEN_VERSION) return { ok: false, reason: 'unsupported_version' };
  const payloadBytes = base64UrlDecode(payloadPart);
  const signature = base64UrlDecode(signaturePart);
  if (payloadBytes === null || signature === null) return { ok: false, reason: 'malformed' };
  const expected = await hmacSha256(options.secret, `${version}.${payloadPart}`);
  if (!constantTimeEqual(signature, expected)) return { ok: false, reason: 'bad_signature' };
  const payload = parsePayload(payloadBytes);
  if (payload === null) return { ok: false, reason: 'malformed' };
  const now = options.nowSeconds;
  if (payload.exp - payload.iat > JOB_TOKEN_MAX_TTL_SECONDS) return { ok: false, reason: 'ttl_too_long' };
  if (payload.iat > now + JOB_TOKEN_CLOCK_SKEW_SECONDS) return { ok: false, reason: 'not_yet_valid' };
  if (payload.exp <= now - JOB_TOKEN_CLOCK_SKEW_SECONDS) return { ok: false, reason: 'expired' };
  if (payload.job !== options.expectedJob) return { ok: false, reason: 'wrong_job' };
  if (!issuerMayCall(payload.iss, payload.job)) return { ok: false, reason: 'issuer_not_allowed' };
  return { ok: true, payload };
}

/** Test and local tooling helper; production minting lives in the jobs Worker and `pnpm ops:job`. */
export async function mintJobToken(options: {
  readonly job: string;
  readonly runId: string;
  readonly issuer: JobTokenIssuer;
  readonly secret: string;
  readonly nowSeconds: number;
  readonly ttlSeconds?: number;
}): Promise<string> {
  const ttl = options.ttlSeconds ?? 120;
  const payload: JobTokenPayload = { job: options.job, run_id: options.runId, iss: options.issuer, iat: options.nowSeconds, exp: options.nowSeconds + ttl };
  const body = `${JOB_TOKEN_VERSION}.${base64UrlEncode(encoder.encode(JSON.stringify(payload)))}`;
  return `${body}.${base64UrlEncode(await hmacSha256(options.secret, body))}`;
}
