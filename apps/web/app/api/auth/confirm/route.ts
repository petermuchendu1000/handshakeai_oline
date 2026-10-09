/**
 * `GET /api/auth/confirm?attempt=…&token_hash=…&type=…`: the link in the sign-in email (10 §4.1; S-02, S-03).
 * The link is honoured only in the browser that asked for it (nonce cookie); anywhere else the token is not
 * consumed and the person is sent to S-02 to enter the code (session-fixation guard, 10 §2.2).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { completeWithLink } from '@pantheons/iam';
import { clearPendingSignIn, ensureDeviceId, readAuthCookies, writeMfaFactor, writeSession } from '@/server/auth-cookies';
import { iamRuntime } from '@/server/iam-runtime';
import { requestFacts } from '@/server/request';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const req = await requestFacts();
  const go = (path: string) => NextResponse.redirect(new URL(path, req?.origin ?? request.nextUrl.origin), 303);
  if (req === null) return go('/');
  const cookies = await readAuthCookies();
  const query = request.nextUrl.searchParams;
  const attemptFromLink = query.get('attempt');
  const outcome = await completeWithLink(iamRuntime(), req, {
    attemptId: attemptFromLink !== null && attemptFromLink === cookies.attemptId ? attemptFromLink : null,
    browserNonce: cookies.nonce,
    tokenHash: query.get('token_hash'),
    type: query.get('type'),
    deviceId: await ensureDeviceId(),
  });
  if (!outcome.ok) {
    if (outcome.error.code === 'IAM.HOST_NOT_ALLOWED') return go('/auth/no-access');
    return go(`/auth?error=${encodeURIComponent(outcome.error.code)}`);
  }
  switch (outcome.value.kind) {
    case 'other_browser':
      return go('/auth/check-email?notice=other_browser');
    case 'expired':
    case 'used':
    case 'invalid':
      return go(`/auth/link-expired?reason=${outcome.value.kind}`);
    case 'signed_in': {
      const signedIn = outcome.value.signedIn;
      await writeSession(signedIn.session);
      await clearPendingSignIn();
      const next = encodeURIComponent(signedIn.redirectTo);
      if (signedIn.mfa.kind === 'challenge') {
        await writeMfaFactor(signedIn.mfa.factorId);
        return go(`/auth/mfa?next=${next}`);
      }
      if (signedIn.mfa.kind === 'setup') return go(`/auth/mfa/setup?next=${next}`);
      return go(signedIn.redirectTo);
    }
  }
}
