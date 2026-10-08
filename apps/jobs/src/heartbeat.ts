/**
 * The per-minute tick (ADR-0020 §4). M0 skeleton: logs a heartbeat and checks the web Worker's
 * `/api/health` (33 §8.6). RelayOutbox and DispatchDueJobs replace the body when the platform
 * module lands; Better Stack heartbeat H1 is pinged from here then (ADR-0030).
 */
import { uuidV7 } from './correlation';
import type { JobsVars } from './env';
import { log } from './log';

export const HEARTBEAT_JOB = 'jobs.heartbeat';
export const HEALTH_TIMEOUT_MS = 5_000;

export interface HealthBody {
  ok: boolean;
  release?: string;
  environment?: string;
}

export interface TickResult {
  correlationId: string;
  outcome: 'ok' | 'failed';
  status: number | null;
  webRelease: string | null;
  durationMs: number;
}

export type HealthFetcher = (request: Request) => Promise<Response>;

function isHealthBody(value: unknown): value is HealthBody {
  return typeof value === 'object' && value !== null && typeof (value as { ok?: unknown }).ok === 'boolean';
}

export async function runHeartbeat(
  vars: JobsVars,
  fetchWeb: HealthFetcher,
  scheduledTime: Date,
  clock: () => number = Date.now,
): Promise<TickResult> {
  const correlationId = uuidV7(clock());
  const started = clock();
  const base = { env: vars.ENVIRONMENT, release: vars.RELEASE_SHA, correlation_id: correlationId, job: HEARTBEAT_JOB };
  log('info', { ...base, event: 'job.run.started', scheduled_time: scheduledTime.toISOString() });

  let status: number | null = null;
  let webRelease: string | null = null;
  let outcome: TickResult['outcome'] = 'failed';
  let errorCode: string | null = null;
  try {
    const request = new Request(new URL('/api/health', vars.WEB_ORIGIN), {
      headers: { 'x-correlation-id': correlationId, accept: 'application/json' },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    const response = await fetchWeb(request);
    status = response.status;
    const body: unknown = await response.json().catch(() => null);
    if (response.ok && isHealthBody(body) && body.ok) {
      outcome = 'ok';
      webRelease = typeof body.release === 'string' ? body.release : null;
    } else {
      errorCode = 'WEB_HEALTH_NOT_OK';
    }
  } catch (error) {
    errorCode = error instanceof Error && error.name === 'TimeoutError' ? 'WEB_HEALTH_TIMEOUT' : 'WEB_HEALTH_UNREACHABLE';
  }

  const durationMs = clock() - started;
  log(outcome === 'ok' ? 'info' : 'error', {
    ...base,
    event: 'job.run.finished',
    outcome,
    status,
    error_code: errorCode,
    web_release: webRelease,
    duration_ms: durationMs,
  });
  return { correlationId, outcome, status, webRelease, durationMs };
}
