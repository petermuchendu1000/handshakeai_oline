/**
 * pantheons-jobs Worker entry (ADR-0020, 26 §4.4, 33 §2.2).
 * - scheduled(): the single `* * * * *` Cron Trigger, and the only thing in Pantheons that makes a schedule
 *   happen. It runs the dispatch tick (`POST /api/dispatch` on the web Worker, through the service binding),
 *   which syncs `platform.schedules` on a fresh release, relays the outbox, claims every due slot and runs its
 *   job. A tick that cannot dispatch throws, so the cron invocation is recorded as failed in Workers Logs and
 *   the Sentry cron monitor misses its check-in.
 *
 *   Until this landed the tick only called `GET /api/health` ("for now each tick logs a heartbeat"), so none of
 *   the 171 declared jobs could fire in any environment — sixty of them commitment-critical — and nothing said
 *   so. The web health check is kept as a second signal, but it no longer stands in for dispatching.
 * - fetch(): `GET /health` (33 §8.6).
 */
import { runDispatchTick } from './dispatch';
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
    const scheduledTime = new Date(controller.scheduledTime);
    const fetchWeb = (request: Request): Promise<Response> => env.WEB.fetch(request);

    const dispatch = await runDispatchTick(vars, fetchWeb, scheduledTime);
    // The web health check stays as a second, independent signal; it is no longer the tick's purpose.
    const heartbeat = await runHeartbeat(vars, fetchWeb, scheduledTime);

    if (dispatch.outcome === 'failed') {
      throw new Error(`platform.dispatch_due_jobs failed (status ${String(dispatch.status)}: ${dispatch.failures.join(',') || 'unknown'})`);
    }
    if (heartbeat.outcome !== 'ok') {
      throw new Error(`jobs.heartbeat failed (status ${String(heartbeat.status)})`);
    }
    // A partial tick (a job failed, or a commitment-critical schedule is missing) is recorded as a failed cron
    // invocation too: ADR-0030 pings H1/H3 only on a clean tick, so this is what pages the founder.
    if (dispatch.outcome === 'partial' || !dispatch.heartbeatAllPass) {
      throw new Error(`platform.dispatch_due_jobs incomplete (${dispatch.failures.join(',') || 'heartbeat_withheld'})`);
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
