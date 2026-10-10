/**
 * `/r/keys.json` (19 §4.4): the public Ed25519 signing keys a verifier checks a Record code's signature against.
 * Mirrors `/.well-known/pantheons-signing-keys.json` for the `record` purpose. Public, cacheable.
 */
import { GetSigningKeys } from '@pantheons/contracts/record';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';

export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export async function GET(): Promise<Response> {
  const r = await runQuery(GetSigningKeys, anon(), {});
  if (!r.ok) return Response.json({ keys: [] }, { status: 200 });
  return Response.json(r.value, { headers: { 'cache-control': 'public, max-age=300' } });
}
