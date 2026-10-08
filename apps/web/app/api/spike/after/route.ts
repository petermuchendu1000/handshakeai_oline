/**
 * ADR-0001 week-1 spike: `after()` on Workers. Not available in production (404).
 * GET → schedules work with `after()` that writes `spike/after/<id>` to the ISR cache bucket
 * after the response has been sent; GET ?id=<id> → reports whether that object exists.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { after } from 'next/server';
import { uuidV7, isUuidV7 } from '@/server/correlation';
import { getServerEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

const AFTER_DELAY_MS = 1500;

export async function GET(request: Request): Promise<Response> {
  if (getServerEnv().ENVIRONMENT === 'production') return new Response('Not found', { status: 404 });
  const bucket = getCloudflareContext().env.NEXT_INC_CACHE_R2_BUCKET;
  if (!bucket) return new Response('R2 binding missing', { status: 500 });
  const id = new URL(request.url).searchParams.get('id');
  const noStore = { 'cache-control': 'no-store' };
  if (id !== null) {
    if (!isUuidV7(id)) return Response.json({ ok: false }, { status: 400, headers: noStore });
    const object = await bucket.get(`spike/after/${id}`);
    return Response.json(
      { ok: true, id, written: object !== null, value: object ? await object.text() : null },
      { headers: noStore },
    );
  }
  const newId = uuidV7();
  const respondedAt = new Date().toISOString();
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, AFTER_DELAY_MS));
    await bucket.put(`spike/after/${newId}`, JSON.stringify({ respondedAt, writtenAt: new Date().toISOString() }));
  });
  return Response.json({ ok: true, id: newId, respondedAt }, { headers: noStore });
}
