/**
 * `GET /api/auth/refresh?next=…`: Server Components cannot write cookies, so a page whose access token expired
 * sends the browser here. A valid refresh token yields new tokens and a redirect back to `next`; otherwise S-10
 * with `next` preserved (C1 `iam.reauth_preserves_next`).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@pantheons/iam';
import { clearSession, readAuthCookies, writeSession } from '@/server/auth-cookies';
import { iamRuntime } from '@/server/iam-runtime';
import { requestFacts } from '@/server/request';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const req = await requestFacts();
  const origin = req?.origin ?? request.nextUrl.origin;
  const next = safeNextPath(request.nextUrl.searchParams.get('next')) ?? '/';
  const { refreshToken } = await readAuthCookies();
  if (refreshToken) {
    const refreshed = await iamRuntime().auth.refresh(refreshToken);
    if (refreshed.ok) {
      await writeSession(refreshed.value);
      return NextResponse.redirect(new URL(next, origin), 303);
    }
  }
  await clearSession();
  return NextResponse.redirect(new URL(`/auth/session-expired?next=${encodeURIComponent(next)}`, origin), 303);
}
