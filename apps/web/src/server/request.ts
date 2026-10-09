/**
 * Request facts for flows (iam RequestFacts): correlation ID and surface set by the middleware (33 §8.3), the
 * public origin for links in emails, the client IP (hashed before use) and the user agent (reduced to a label).
 */
import 'server-only';
import { headers } from 'next/headers';
import type { RequestFacts } from '@pantheons/iam';
import { CORRELATION_HEADER, uuidV7 } from './correlation';

const SURFACE_HEADER = 'x-pa-surface';

export type AuthHost = RequestFacts['host'];

export function hostOfSurface(surface: string | null): AuthHost | null {
  return surface === 'app' || surface === 'labs' || surface === 'ops' ? surface : null;
}

export async function requestFacts(): Promise<RequestFacts | null> {
  const h = await headers();
  const host = hostOfSurface(h.get(SURFACE_HEADER));
  if (host === null) return null;
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  const proto = h.get('x-forwarded-proto') ?? (hostHeader.includes('localhost') ? 'http' : 'https');
  return {
    correlationId: h.get(CORRELATION_HEADER) ?? uuidV7(),
    host,
    origin: `${proto}://${hostHeader}`,
    ip: h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    userAgent: h.get('user-agent'),
  };
}
