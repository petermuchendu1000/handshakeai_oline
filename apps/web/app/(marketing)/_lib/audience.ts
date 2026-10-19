/**
 * Which side of the site this visitor is reading.
 *
 * The middleware records a front door the moment somebody chooses one (ADR-0045), and a page that belongs to
 * neither side reads it back here. Nobody is asked twice, and nothing is inferred: a visitor who has chosen
 * nothing is a practitioner, because that is who most of the site is for and who the apex greets.
 */
import { cookies } from 'next/headers';
import { AUDIENCE_COOKIE, type Audience } from '@/server/surface';

export async function visitorAudience(): Promise<Audience> {
  const jar = await cookies();
  return jar.get(AUDIENCE_COOKIE)?.value === 'labs' ? 'labs' : 'practitioners';
}
