/**
 * Baseline web hardening (30 §3.5) and non-production indexing rules (33 §4.2).
 *
 * CSP: `default-src 'self'`; scripts by per-request nonce with `strict-dynamic`;
 * `frame-ancestors 'none'`; `form-action 'self'`. Not yet included, because the things they
 * name do not exist yet: the Supabase project URL and the PostHog reverse-proxy path in
 * `connect-src`, the Didit (E-06) and Cal.com (M-43) `frame-src` exceptions, and the
 * `report-to` endpoint. Each is added with the feature that needs it.
 *
 * The one host exception that IS here is Cloudflare Turnstile (`02` row 14; 30 §3.5 TB1): the
 * bot check on every public write (S-01, E-09, M-19, M-41, S-14) loads its script from
 * `challenges.cloudflare.com` and renders the challenge in an iframe on the same host, so that
 * one host is named in `script-src` and `frame-src` and nothing else changes. `frame-src` was
 * `'none'`, which blocked the widget outright. `script-src` keeps its nonce and
 * `strict-dynamic`, so a CSP3 browser still only runs the nonced tag and what it loads; the host
 * entry is what a CSP2-only browser falls back to.
 */
import type { Environment } from './surface';

export const NONCE_HEADER = 'x-nonce';

export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export interface CspOptions {
  nonce: string;
  environment: Environment;
  /** `next dev` needs eval for React debugging and a websocket for HMR. */
  isDevServer: boolean;
}

/** Cloudflare Turnstile's script and challenge-iframe host (`(marketing)/_components/bot-check.tsx`). */
export const TURNSTILE_HOST = 'https://challenges.cloudflare.com';

export function contentSecurityPolicy({ nonce, environment, isDevServer }: CspOptions): string {
  const scriptSrc = [`'self'`, `'nonce-${nonce}'`, `'strict-dynamic'`, TURNSTILE_HOST];
  if (isDevServer) scriptSrc.push(`'unsafe-eval'`);
  const connectSrc = [`'self'`];
  if (isDevServer) connectSrc.push('ws:');
  const directives = [
    `default-src 'self'`,
    `script-src ${scriptSrc.join(' ')}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' data: blob:`,
    `font-src 'self'`,
    `connect-src ${connectSrc.join(' ')}`,
    `frame-src ${TURNSTILE_HOST}`,
    `frame-ancestors 'none'`,
    `form-action 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
  ];
  // Upgrading would break plain-http local hosts (localhost, *.localhost).
  if (environment !== 'local') directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

/** Headers set on every response (pages and API). */
export function baselineHeaders(environment: Environment, pathname: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    // `no-referrer` on Practice Record share links (30 §3.5).
    'Referrer-Policy': pathname.startsWith('/r/s/') ? 'no-referrer' : 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'camera=(), microphone=(), geolocation=(), clipboard-read=(), display-capture=()',
  };
  if (environment !== 'local') {
    headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload';
  }
  if (environment !== 'production') {
    headers['X-Robots-Tag'] = 'noindex, nofollow';
  }
  return headers;
}
