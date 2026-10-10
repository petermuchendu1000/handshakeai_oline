/**
 * The per-minute dispatch tick (26 §4.4, ADR-0020 §4). This replaces the heartbeat-only body: the tick mints a
 * job token for `platform.dispatch_due_jobs` and calls `POST /api/dispatch` on the web Worker through the
 * service binding, which is where the database and the job registry are.
 *
 * Until now the tick only called `GET /api/health`, so nothing scheduled in Pantheons could fire — including
 * sixty commitment-critical jobs. Two rules follow from that:
 *   - A tick that cannot dispatch THROWS, so the cron invocation is recorded as failed in Workers Logs and the
 *     Sentry cron monitor misses its check-in. Silence is what hid the gap for a week.
 *   - A missing `JOB_TOKEN_SECRET` is a configuration failure, not a reason to fall back to a heartbeat: the
 *     tick logs `dispatch.not_configured` and throws.
 */
import { uuidV7 } from './correlation';
import type { JobsVars } from './env';
import { log } from './log';

export const DISPATCH_JOB = 'platform.dispatch_due_jobs';
export const DISPATCH_TIMEOUT_MS = 55_000;

export interface DispatchResult {
  readonly correlationId: string;
  readonly outcome: 'ok' | 'partial' | 'failed';
  readonly status: number | null;
  readonly dispatched: number;
  readonly dueCount: number;
  readonly relayed: number;
  readonly heartbeatAllPass: boolean;
  readonly failures: readonly string[];
  readonly durationMs: number;
}

export type WebFetcher = (request: Request) => Promise<Response>;

interface DispatchBody {
  readonly due_count?: number;
  readonly relayed?: number;
  readonly dispatched?: readonly { readonly jobName: string; readonly status: string }[];
  readonly failures?: readonly string[];
  readonly heartbeat?: { readonly all_pass?: boolean; readonly failures?: readonly string[] };
}

function isDispatchBody(value: unknown): value is DispatchBody {
  return typeof value === 'object' && value !== null;
}

const ENCODER = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * The 36 §3 job-token encoding:
 *
 *     v1.<b64url(JSON{job, run_id, iss, iat, exp})>.<b64url(HMAC-SHA256(secret, "v1." + payloadB64))>
 *
 * THREE dot-separated parts, with the issuer inside the payload — not a separate segment. This used to emit
 * `v1.jobs.<payload>.<sig>`, four parts, and sign that string: `verifyJobToken` refuses anything that is not
 * three parts, and `peekIssuer` reads part 1 as the payload, so it decoded the literal `jobs` and answered
 * null. Every tick the Cron Trigger fired was therefore rejected by `/api/dispatch` with
 * PLATFORM.UNAUTHENTICATED before any job could run — the minute dispatcher could not authenticate at all.
 *
 * Minted here rather than imported from `@pantheons/platform`, because this Worker must not pull in the
 * module's database dependencies; `modules/platform/src/domain/job-token.ts` holds the verifier and the same
 * encoding, and `job-token.test.ts` holds the round trip between them.
 */
export async function mintTickToken(options: { job: string; runId: string; secret: string; nowSeconds: number; ttlSeconds?: number }): Promise<string> {
  const payload = {
    job: options.job,
    run_id: options.runId,
    iss: 'jobs',
    iat: options.nowSeconds,
    exp: options.nowSeconds + (options.ttlSeconds ?? 120),
  };
  const message = `v1.${base64url(ENCODER.encode(JSON.stringify(payload)))}`;
  const key = await crypto.subtle.importKey('raw', ENCODER.encode(options.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, ENCODER.encode(message)));
  return `${message}.${base64url(signature)}`;
}

export async function runDispatchTick(
  vars: JobsVars,
  fetchWeb: WebFetcher,
  scheduledTime: Date,
  clock: () => number = Date.now,
): Promise<DispatchResult> {
  const correlationId = uuidV7(clock());
  const started = clock();
  const base = { env: vars.ENVIRONMENT, release: vars.RELEASE_SHA, correlation_id: correlationId, job: DISPATCH_JOB };
  log('info', { ...base, event: 'job.run.started', scheduled_time: scheduledTime.toISOString() });

  const secret = vars.JOB_TOKEN_SECRET;
  if (secret === undefined || secret === '') {
    log('error', { ...base, event: 'dispatch.not_configured', error_code: 'JOB_TOKEN_SECRET_MISSING' });
    return {
      correlationId,
      outcome: 'failed',
      status: null,
      dispatched: 0,
      dueCount: 0,
      relayed: 0,
      heartbeatAllPass: false,
      failures: ['JOB_TOKEN_SECRET_MISSING'],
      durationMs: clock() - started,
    };
  }

  let status: number | null = null;
  let outcome: DispatchResult['outcome'] = 'failed';
  let dispatched = 0;
  let dueCount = 0;
  let relayed = 0;
  let heartbeatAllPass = false;
  let failures: readonly string[] = [];
  let errorCode: string | null = null;

  try {
    const token = await mintTickToken({ job: DISPATCH_JOB, runId: correlationId, secret, nowSeconds: Math.floor(clock() / 1000) });
    const request = new Request(new URL('/api/dispatch', vars.WEB_ORIGIN), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'x-run-id': correlationId,
        'x-correlation-id': correlationId,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ scheduled_time: scheduledTime.toISOString() }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    const response = await fetchWeb(request);
    status = response.status;
    const body: unknown = await response.json().catch(() => null);
    if (isDispatchBody(body)) {
      dueCount = typeof body.due_count === 'number' ? body.due_count : 0;
      relayed = typeof body.relayed === 'number' ? body.relayed : 0;
      dispatched = Array.isArray(body.dispatched) ? body.dispatched.length : 0;
      failures = Array.isArray(body.failures) ? body.failures : [];
      heartbeatAllPass = body.heartbeat?.all_pass === true;
      if (!heartbeatAllPass && (body.heartbeat?.failures?.length ?? 0) > 0) {
        failures = [...failures, ...(body.heartbeat?.failures ?? [])];
      }
    }
    if (response.ok && failures.length === 0) outcome = 'ok';
    else if (response.status === 207 || (response.ok && failures.length > 0)) outcome = 'partial';
    else errorCode = `DISPATCH_HTTP_${String(response.status)}`;
  } catch (error) {
    errorCode = error instanceof Error && error.name === 'TimeoutError' ? 'DISPATCH_TIMEOUT' : 'DISPATCH_UNREACHABLE';
  }

  const durationMs = clock() - started;
  log(outcome === 'ok' ? 'info' : 'error', {
    ...base,
    event: 'job.run.finished',
    outcome,
    status,
    error_code: errorCode,
    due_count: dueCount,
    dispatched,
    relayed,
    heartbeat_all_pass: heartbeatAllPass,
    failures: failures.length > 0 ? failures.join(',') : null,
    duration_ms: durationMs,
  });
  return {
    correlationId,
    outcome,
    status,
    dispatched,
    dueCount,
    relayed,
    heartbeatAllPass,
    failures: errorCode === null ? failures : [...failures, errorCode],
    durationMs,
  };
}
