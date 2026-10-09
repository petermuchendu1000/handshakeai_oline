/**
 * `POST /api/auth/sign-out`: revoke this session (immediate for every server read, I-10-06), end the provider
 * session, clear cookies, go to S-01. A plain form POST, so it works without JavaScript.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { signOut } from '@pantheons/iam';
import { currentActor } from '@/server/actor';
import { clearSession, readAuthCookies } from '@/server/auth-cookies';
import { iamRuntime } from '@/server/iam-runtime';
import { requestFacts } from '@/server/request';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const req = await requestFacts();
  const resolved = await currentActor();
  const { accessToken } = await readAuthCookies();
  if (resolved.status === 'active' && accessToken) {
    await signOut(iamRuntime(), resolved.actor, resolved.view.sessionContextId, accessToken);
  }
  await clearSession();
  return NextResponse.redirect(new URL('/auth', req?.origin ?? request.nextUrl.origin), 303);
}
