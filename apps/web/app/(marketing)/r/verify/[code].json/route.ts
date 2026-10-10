/**
 * `/r/verify/:code.json` (19 §4.4 item 5): the canonical signed payload, signature and key reference, for an
 * offline check against `/r/keys.json`. Public; a missing or withdrawn code returns 404.
 */
import { GetVerifyPayload } from '@pantheons/contracts/record';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';

export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }): Promise<Response> {
  const { code } = await params;
  const r = await runQuery(GetVerifyPayload, anon(), { code: code.replace(/\.json$/, '') });
  if (!r.ok || r.value === null) return Response.json({ error: 'not_found' }, { status: 404 });
  return Response.json(r.value, { headers: { 'cache-control': 'public, max-age=300' } });
}
