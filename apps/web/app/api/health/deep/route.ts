/**
 * `GET /api/health/deep` (33 §8.6): `ok` plus one boolean per dependency with an as-of instant, HTTP 503 when any
 * is false. Booleans only, no counts and no names — Better Stack U2 (keyword `"ok":true`), the Sentry uptime
 * monitor and the S-07 incident card read it unauthenticated, so it must say whether the platform is serving
 * without saying anything about its insides.
 *
 * `deploy-production.yml` curls it with `-sSf` after the traffic switch, so a 503 or a 404 here fails the smoke
 * test and triggers the rollback — the route not existing is why a first production deploy would roll itself back.
 *
 * Two readings of 33 §8.6 are recorded rather than guessed at:
 *
 *   - **dispatcher.** The spec says "last tick < 3 min", but nothing writes a dispatcher tick: `platform.schedules`
 *     records each job's `last_succeeded_at`, and the dispatcher is the cron that drives them, not a row. This uses
 *     the signal the platform already computes — every commitment-critical schedule inside its own grace — which is
 *     what ADR-0030 gates the H1/H3 heartbeats on. A dead dispatcher takes every schedule out of grace, so the
 *     check still fails; it fails a few minutes later than a tick row would, and cannot be fooled by a cron that
 *     ticks while every job it should run fails.
 *   - **auth and storage** are reachability probes, not deep checks: `pantheons/admin-client-fence` (ADR-0016)
 *     keeps the admin key names inside their two ports, so this route holds no credential that could list a bucket
 *     or a user. A 5xx or a network error is down; anything the service answers is up.
 */
import { GetConfigParameter, GetOpsHealth } from '@pantheons/contracts/platform';
import { systemActor } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

/** 33 §8.6 gives the database check 2 s; the same ceiling keeps one slow dependency from holding the monitor open. */
const TIMEOUT_MS = 2_000;
/** `platform.relay_lag_alert_seconds` as seeded (20261008100500_platform_reference_data.sql), if the row is absent. */
const RELAY_LAG_FALLBACK_SECONDS = 300;

type Check = { readonly ok: boolean; readonly asOf: string };

const check = (ok: boolean, asOf: string): Check => ({ ok, asOf });

/** Reachability only: a response — any response short of 5xx — means the service is answering. */
async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.status < 500;
  } catch {
    return false;
  }
}

async function relayThresholdSeconds(correlationId: string): Promise<number> {
  const result = await runQuery(GetConfigParameter, systemActor('platform.health_deep', correlationId), {
    key: 'platform.relay_lag_alert_seconds',
  });
  if (!result.ok || result.value === null) return RELAY_LAG_FALLBACK_SECONDS;
  const value = Number(result.value.value);
  return Number.isFinite(value) && value > 0 ? value : RELAY_LAG_FALLBACK_SECONDS;
}

export async function GET(): Promise<Response> {
  const correlationId = crypto.randomUUID();
  const env = getServerEnv();
  const supabaseUrl = env.SUPABASE_URL?.replace(/\/$/, '') ?? null;

  const [health, threshold, authOk, storageOk] = await Promise.all([
    runQuery(GetOpsHealth, systemActor('platform.health_deep', correlationId), {}),
    relayThresholdSeconds(correlationId),
    // The JWKS endpoint is the one auth path the app itself depends on to verify a session (iam/jwt.ts).
    supabaseUrl === null ? Promise.resolve(false) : reachable(`${supabaseUrl}/auth/v1/.well-known/jwks.json`),
    supabaseUrl === null ? Promise.resolve(false) : reachable(`${supabaseUrl}/storage/v1/`),
  ]);

  // GetOpsHealth reads `platform.schedules` and the outbox, so its own success is the database check.
  const now = new Date().toISOString();
  const asOf = health.ok ? health.value.asOf : now;
  const checks: Record<string, Check> = {
    db: check(health.ok, asOf),
    auth: check(authOk, now),
    storage: check(storageOk, now),
    relay: check(health.ok && health.value.relayLagSeconds <= threshold, asOf),
    dispatcher: check(
      health.ok && health.value.criticalSchedules.length > 0 && health.value.criticalSchedules.every((s) => !s.isEnabled || s.withinGrace),
      asOf,
    ),
  };

  const ok = Object.values(checks).every((c) => c.ok);
  return Response.json(
    { ok, release: env.RELEASE_SHA, environment: env.ENVIRONMENT, checks },
    {
      status: ok ? 200 : 503,
      headers: {
        // 33 §8.6: cached 30 s at the edge. U2 polls every minute from two regions, so this halves the load
        // without letting an incident hide for longer than one poll.
        'cache-control': 'public, max-age=0, s-maxage=30',
        'x-robots-tag': 'noindex, nofollow',
      },
    },
  );
}
