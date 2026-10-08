/**
 * GET /api/health on every host (33 §8.6): `{"ok":true,"release":"…","environment":"…"}`,
 * no I/O. Used by the post-deploy smoke test, Better Stack U3 and the jobs Worker heartbeat.
 */
import { ConfigInvalidError, getServerEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  try {
    const env = getServerEnv();
    return Response.json(
      { ok: true, release: env.RELEASE_SHA, environment: env.ENVIRONMENT },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof ConfigInvalidError) {
      return Response.json(
        { ok: false, code: error.code },
        { status: 500, headers: { 'cache-control': 'no-store' } },
      );
    }
    throw error;
  }
}
