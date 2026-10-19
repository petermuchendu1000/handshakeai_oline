/**
 * Edge middleware (ADR-0001 decision 4: edge runtime only, host routing and cheap redirects;
 * OpenNext does not support Node.js middleware / Next 16 `proxy.ts`).
 *
 * Does: host → surface routing (01 §1.2, 33 §3.4, §4.2), internal-shell protection, the
 * non-production `pa_surface` chooser cookie, a UUIDv7 correlation ID per request (33 §8.3),
 * a per-request CSP nonce and the baseline security headers (30 §3.5).
 *
 * Not yet: the KV maintenance check (26 §4.9) and the Workers rate-limit binding, which need
 * KV and rate-limit bindings; full Cloudflare Access JWT verification on `ops.` (R-083), which
 * needs the Access application's team domain and audience. Until then production `ops.`
 * requests without an Access assertion header are refused.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { CORRELATION_HEADER, uuidV7 } from './src/server/correlation';
import { logError } from './src/server/log';
import {
  NONCE_HEADER,
  baselineHeaders,
  contentSecurityPolicy,
  createNonce,
} from './src/server/security-headers';
import {
  APEX_HOST,
  AUDIENCE_COOKIE,
  PATHNAME_HEADER,
  SURFACE_CHOOSER_PATH,
  SURFACE_COOKIE,
  SURFACE_HEADER,
  audienceOfPath,
  audienceOfQuery,
  isEnvironment,
  isPassThroughPath,
  namesInternalShell,
  resolveHost,
  shellPath,
} from './src/server/surface';

export { SURFACE_HEADER };
const ACCESS_ASSERTION_HEADER = 'cf-access-jwt-assertion';

function plain(status: number, body: string, headers: Record<string, string>): NextResponse {
  return new NextResponse(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function middleware(request: NextRequest): NextResponse {
  const correlationId = uuidV7();
  const environment = process.env.ENVIRONMENT;
  if (!isEnvironment(environment)) {
    logError({
      event: 'config.invalid',
      correlation_id: correlationId,
      error_code: 'CONFIG_INVALID',
      variables: ['ENVIRONMENT'],
    });
    return plain(500, 'CONFIG_INVALID', { [CORRELATION_HEADER]: correlationId });
  }

  const { pathname, search } = request.nextUrl;
  const common = { ...baselineHeaders(environment, pathname), [CORRELATION_HEADER]: correlationId };

  const decision = resolveHost(
    request.headers.get('host'),
    environment,
    request.cookies.get(SURFACE_COOKIE)?.value,
  );
  if (decision.kind === 'redirect-apex') {
    return NextResponse.redirect(`https://${APEX_HOST}${pathname}${search}`, {
      status: 308,
      headers: common,
    });
  }
  if (decision.kind === 'unknown-host') return plain(404, 'Not found', common);
  if (namesInternalShell(pathname)) return plain(404, 'Not found', common);
  if (pathname === SURFACE_CHOOSER_PATH && environment === 'production') {
    return plain(404, 'Not found', common);
  }
  const { surface } = decision;
  if (
    surface === 'ops' &&
    environment === 'production' &&
    !request.headers.get(ACCESS_ASSERTION_HEADER)
  ) {
    return plain(403, 'Forbidden', common);
  }

  const nonce = createNonce();
  const csp = contentSecurityPolicy({
    nonce,
    environment,
    isDevServer: process.env.NODE_ENV === 'development',
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(CORRELATION_HEADER, correlationId);
  requestHeaders.set(SURFACE_HEADER, surface);
  requestHeaders.set(NONCE_HEADER, nonce);
  // The request target, so `requireActor` can send someone back to the exact URL they were on
  // rather than the bare path constant the page passed it. Without this a `?notice=` is lost on
  // every re-auth bounce, and the confirmation of whatever the person just did never appears.
  // `actor.ts` only trusts it when it starts with the caller's own path, so it can add a query
  // string back but can never redirect someone somewhere else.
  requestHeaders.set(PATHNAME_HEADER, `${pathname}${request.nextUrl.search}`);
  // Next.js reads the nonce from the request CSP header and applies it to its own scripts.
  requestHeaders.set('content-security-policy', csp);

  /*
   * The apex is where the two audiences part, and a visitor who has already parted should not be asked
   * again: clicking either side of the header fork lands on that side's front door, and this records it.
   * The apex then honours the record. `?for=` is an explicit choice and always wins, which is also how
   * somebody gets back to the other side.
   *
   * It is decided here rather than in the browser so the right page is the first one served, with no flash
   * of the wrong one, and so it keeps working with JavaScript off. A crawler carries no cookie and always
   * gets the apex itself.
   */
  const chosen =
    surface === 'marketing'
      ? (audienceOfQuery(request.nextUrl.searchParams) ?? audienceOfPath(pathname))
      : null;
  const remembered = request.cookies.get(AUDIENCE_COOKIE)?.value;
  /*
   * Only a bare apex redirects, and only when the visitor is arriving rather than moving about.
   *
   * `/?do=rubric` is somebody following a link into a particular part of the home page, and sending them to the
   * lab home would throw that away. And `Sec-Fetch-Site: same-origin` means they got here from our own site: the
   * wordmark, a footer link, or the back button out of /labs. Redirecting those would trap somebody who pressed
   * back, and would quietly overrule a person who just clicked "home". Arriving fresh, from a bookmark, a link
   * or the address bar, is the case this is for.
   */
  const arriving = (request.headers.get('sec-fetch-site') ?? 'none') !== 'same-origin';
  if (surface === 'marketing' && pathname === '/' && search === '' && arriving && remembered === 'labs') {
    const home = NextResponse.redirect(new URL('/labs', request.url), { status: 307, headers: common });
    home.headers.set('content-security-policy', csp);
    return home;
  }

  const target = isPassThroughPath(pathname) ? pathname : shellPath(surface, pathname);
  const response =
    target === pathname
      ? NextResponse.next({ request: { headers: requestHeaders } })
      : NextResponse.rewrite(new URL(`${target}${search}`, request.url), {
          request: { headers: requestHeaders },
        });

  response.headers.set('content-security-policy', csp);
  for (const [name, value] of Object.entries(common)) response.headers.set(name, value);
  // A word, never an identifier, and read by nothing but the apex redirect above.
  if (chosen !== null && chosen !== remembered) {
    response.cookies.set(AUDIENCE_COOKIE, chosen, {
      path: '/',
      sameSite: 'lax',
      secure: environment === 'production' || environment === 'staging',
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 180,
    });
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|favicon.svg|apple-touch-icon.png).*)'],
};
