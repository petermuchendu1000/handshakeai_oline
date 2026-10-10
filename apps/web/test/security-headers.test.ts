import { describe, expect, it } from 'vitest';
import { baselineHeaders, contentSecurityPolicy, createNonce } from '@/server/security-headers';

describe('baseline web hardening (30 §3.5)', () => {
  it('builds a nonce CSP with the required directives', () => {
    const csp = contentSecurityPolicy({ nonce: 'abc', environment: 'production', isDevServer: false });
    expect(csp).toContain(`default-src 'self'`);
    expect(csp).toContain(`script-src 'self' 'nonce-abc' 'strict-dynamic'`);
    expect(csp).toContain(`frame-ancestors 'none'`);
    expect(csp).toContain(`form-action 'self'`);
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('unsafe-inline');
  });

  it('names Cloudflare Turnstile in script-src and frame-src, and nothing else', () => {
    const csp = contentSecurityPolicy({ nonce: 'abc', environment: 'production', isDevServer: false });
    // The bot check's script and its challenge iframe (30 §3.5 TB1); frame-src was 'none', which blocked it.
    expect(csp).toContain(`script-src 'self' 'nonce-abc' 'strict-dynamic' https://challenges.cloudflare.com`);
    expect(csp).toContain('frame-src https://challenges.cloudflare.com');
    expect(csp).not.toContain(`frame-src 'none'`);
    // No other directive gains a host: the widget needs no connect-src, img-src or style-src change.
    expect(csp).toContain(`connect-src 'self'`);
    expect(csp).toContain(`img-src 'self' data: blob:`);
    expect(csp).toContain(`style-src 'self' 'nonce-abc'`);
    expect(csp.match(/challenges\.cloudflare\.com/g)).toHaveLength(2);
  });

  it('allows eval only for the dev server and never upgrades local http', () => {
    const csp = contentSecurityPolicy({ nonce: 'n', environment: 'local', isDevServer: true });
    expect(csp).toContain(`'unsafe-eval'`);
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('sets HSTS, nosniff, referrer and permissions policies; noindex outside production', () => {
    const prod = baselineHeaders('production', '/');
    expect(prod['Strict-Transport-Security']).toBe('max-age=63072000; includeSubDomains; preload');
    expect(prod['X-Content-Type-Options']).toBe('nosniff');
    expect(prod['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(prod['Permissions-Policy']).toContain('camera=()');
    expect(prod['X-Robots-Tag']).toBeUndefined();
    expect(baselineHeaders('staging', '/')['X-Robots-Tag']).toBe('noindex, nofollow');
    expect(baselineHeaders('local', '/')['Strict-Transport-Security']).toBeUndefined();
    expect(baselineHeaders('production', '/r/s/abc')['Referrer-Policy']).toBe('no-referrer');
  });

  it('creates distinct base64 nonces', () => {
    const a = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(createNonce()).not.toBe(a);
  });
});
