/**
 * pantheons-jobs Worker entry (ADR-0020, 26 §4.4, 33 §2.2).
 * - scheduled(): the single `* * * * *` Cron Trigger. A failed heartbeat throws so the cron
 *   event is recorded as failed in Workers Logs and the dashboard.
 * - fetch(): `GET /health` (33 §8.6). Last-tick and last-relay instants need storage (KV or
 *   Postgres) and are added with the relay; for now it reports release and environment.
 */
import { ConfigInvalidError, parseJobsVars, type JobsVars } from './env';
import { runHeartbeat } from './heartbeat';
import { log } from './log';

function loadVars(env: Env): JobsVars {
  try {
    return parseJobsVars(env as unknown as Record<string, unknown>);
  } catch (error) {
    if (error instanceof ConfigInvalidError) {
      log('error', { event: 'config.invalid', error_code: error.code, variables: error.variables });
    }
    throw error;
  }
}

export default {
  async scheduled(controller, env): Promise<void> {
    const vars = loadVars(env);
    const result = await runHeartbeat(vars, (request) => env.WEB.fetch(request), new Date(controller.scheduledTime));
    if (result.outcome !== 'ok') {
      throw new Error(`jobs.heartbeat failed (status ${String(result.status)})`);
    }
  },

  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.pathname !== '/health') {
      return new Response('Not found', { status: 404 });
    }
    try {
      const vars = loadVars(env);
      return Response.json(
        { ok: true, service: 'jobs', release: vars.RELEASE_SHA, environment: vars.ENVIRONMENT },
        { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } },
      );
    } catch {
      return Response.json({ ok: false, code: 'CONFIG_INVALID' }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
