/**
 * Job tokens for calls to `/api/jobs/<job>` (26 §4.4 step 4, 33 §4.3 item 5, 30 §6.2).
 *
 * 26 fixes the ingredients ("HMAC over job name, run ID and expiry") but not the encoding. This
 * module is that encoding, written once so the minting side (CI, `pnpm ops:job`) and the verifying
 * side (the web Worker's `/api/jobs` handler) can share it. It uses only WebCrypto, so it runs
 * unchanged in Node 22 and in the Workers runtime.
 *
 *   token   = "v1." + b64url(payloadJson) + "." + b64url(HMAC-SHA256(secret, "v1." + b64url(payloadJson)))
 *   payload = { job, run_id, iss, iat, exp }   (seconds since the epoch)
 *
 * `iss` names the secret family that signed the token, so the verifier picks the right secret and
 * the right allow-list: `jobs` (JOB_TOKEN_SECRET), `ci` (CI_JOB_TOKEN_SECRET, allow-listed jobs
 * only, `35` R-090) or `backup` (BACKUP_JOB_TOKEN_SECRET, `platform.issue_backup_urls` only,
 * `30` §4.6 item 3). Tokens live at most MAX_TTL_SECONDS.
 */

export const TOKEN_VERSION = 'v1';
export const MAX_TTL_SECONDS = 300;

export type JobTokenIssuer = 'jobs' | 'ci' | 'backup';

export interface JobTokenPayload {
  readonly job: string;
  readonly run_id: string;
  readonly iss: JobTokenIssuer;
  readonly iat: number;
  readonly exp: number;
}

export interface MintOptions {
  readonly job: string;
  readonly runId: string;
  readonly issuer: JobTokenIssuer;
  readonly secret: string;
  readonly ttlSeconds?: number;
  readonly nowSeconds?: number;
}

export type VerifyResult =
  | { readonly ok: true; readonly payload: JobTokenPayload }
  | { readonly ok: false; readonly reason: VerifyFailure };

export type VerifyFailure =
  | 'malformed'
  | 'unsupported_version'
  | 'bad_signature'
  | 'expired'
  | 'not_yet_valid'
  | 'ttl_too_long'
  | 'wrong_job'
  | 'wrong_issuer';

const JOB_NAME = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*(\/[a-z][a-z0-9_]*)?$/;
const CLOCK_SKEW_SECONDS = 30;
const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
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

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function assertSecret(secret: string): void {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`job token secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
}

export function isJobName(job: string): boolean {
  return JOB_NAME.test(job);
}

export async function mintJobToken(options: MintOptions): Promise<string> {
  assertSecret(options.secret);
  if (!isJobName(options.job)) throw new Error(`invalid job name: ${options.job}`);
  if (options.runId.length === 0 || options.runId.length > 128) throw new Error('invalid run id');
  const ttl = options.ttlSeconds ?? 120;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > MAX_TTL_SECONDS) {
    throw new Error(`ttlSeconds must be an integer in 1..${MAX_TTL_SECONDS}`);
  }
  const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload: JobTokenPayload = {
    job: options.job,
    run_id: options.runId,
    iss: options.issuer,
    iat,
    exp: iat + ttl,
  };
  const body = `${TOKEN_VERSION}.${toBase64Url(encoder.encode(JSON.stringify(payload)))}`;
  return `${body}.${toBase64Url(await hmac(options.secret, body))}`;
}

function parsePayload(bytes: Uint8Array): JobTokenPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const { job, run_id: runId, iss, iat, exp } = v;
  if (typeof job !== 'string' || typeof runId !== 'string') return null;
  if (iss !== 'jobs' && iss !== 'ci' && iss !== 'backup') return null;
  if (typeof iat !== 'number' || typeof exp !== 'number') return null;
  if (!Number.isInteger(iat) || !Number.isInteger(exp)) return null;
  return { job, run_id: runId, iss, iat, exp };
}

export interface VerifyOptions {
  readonly token: string;
  readonly secret: string;
  readonly expectedJob: string;
  readonly expectedIssuer: JobTokenIssuer;
  readonly nowSeconds?: number;
}

export async function verifyJobToken(options: VerifyOptions): Promise<VerifyResult> {
  assertSecret(options.secret);
  const parts = options.token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  const [version, payloadPart, signaturePart] = parts as [string, string, string];
  if (version !== TOKEN_VERSION) return { ok: false, reason: 'unsupported_version' };
  const payloadBytes = fromBase64Url(payloadPart);
  const signature = fromBase64Url(signaturePart);
  if (payloadBytes === null || signature === null) return { ok: false, reason: 'malformed' };
  const expected = await hmac(options.secret, `${version}.${payloadPart}`);
  if (!constantTimeEqual(signature, expected)) return { ok: false, reason: 'bad_signature' };
  const payload = parsePayload(payloadBytes);
  if (payload === null) return { ok: false, reason: 'malformed' };
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (payload.exp - payload.iat > MAX_TTL_SECONDS) return { ok: false, reason: 'ttl_too_long' };
  if (payload.iat > now + CLOCK_SKEW_SECONDS) return { ok: false, reason: 'not_yet_valid' };
  if (payload.exp <= now - CLOCK_SKEW_SECONDS) return { ok: false, reason: 'expired' };
  if (payload.iss !== options.expectedIssuer) return { ok: false, reason: 'wrong_issuer' };
  if (payload.job !== options.expectedJob) return { ok: false, reason: 'wrong_job' };
  return { ok: true, payload };
}
