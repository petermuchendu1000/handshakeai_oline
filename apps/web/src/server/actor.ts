/**
 * The request's actor for Server Components and Server Actions (10 §4.3). Pages call `requireActor` with their
 * own path: no session → S-05 (`/auth?next=`), expired token → `/api/auth/refresh?next=` (the only place cookies
 * can be rewritten), revoked or policy-expired session → S-10 (`/auth/session-expired?next=`). `next` is always
 * preserved (C1 `iam.reauth_preserves_next`).
 */
import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveActor, type ActorView } from '@pantheons/iam';
import type { ActorContext } from '@pantheons/kernel';
import { readAuthCookies } from './auth-cookies';
import { iamRuntime } from './iam-runtime';
import { requestFacts } from './request';
import { PATHNAME_HEADER } from './surface';

export interface SignedInActor {
  readonly actor: ActorContext;
  readonly view: ActorView;
  readonly accessToken: string;
}

export async function currentActor() {
  const req = await requestFacts();
  if (req === null) return { status: 'anonymous' as const };
  const { accessToken } = await readAuthCookies();
  return resolveActor(iamRuntime(), req, accessToken);
}

/**
 * Where a re-auth bounce should send the person back to. Callers pass their own path constant,
 * which carries no query string, so a `?notice=` is lost on every bounce and the confirmation of
 * whatever they just did never appears. The middleware sets the real request target; we prefer it,
 * but only when it starts with the caller's own path — so the header can restore a query string
 * and can never redirect someone to a different page.
 */
async function returnTarget(path: string): Promise<string> {
  try {
    const target = (await headers()).get(PATHNAME_HEADER);
    return target !== null && target.startsWith(path) ? target : path;
  } catch {
    return path;
  }
}

export async function requireActor(path: string): Promise<SignedInActor> {
  const resolved = await currentActor();
  const next = encodeURIComponent(await returnTarget(path));
  if (resolved.status === 'anonymous') redirect(`/auth?next=${next}`);
  if (resolved.status === 'expired') redirect(`/api/auth/refresh?next=${next}`);
  if (resolved.status === 'signed_out') redirect(`/auth/session-expired?next=${next}`);
  const { accessToken } = await readAuthCookies();
  return { actor: resolved.actor, view: resolved.view, accessToken: accessToken as string };
}
