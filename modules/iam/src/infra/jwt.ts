/**
 * TokenVerifier for Supabase access tokens: signature against the project's JWKS
 * (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`; ES256 locally and after SB-8/SB-10, RS256 also accepted),
 * then `exp`, `aud = authenticated` and the claims IAM needs. HS256 (legacy shared secret) is refused: no code
 * holds that secret (ADR-0016). WebCrypto only, so it runs unchanged in Workers.
 */
import { instantFromEpochMs } from '@pantheons/kernel';
import type { TokenVerifier, VerifiedClaims } from '../domain/ports';
import { defaultFetch, type FetchLike } from './http';

type WebCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

interface Jwk {
  kid?: string;
  kty: string;
  alg?: string;
  crv?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

function b64urlBytes(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function b64urlJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(b64urlBytes(text)));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class JwksTokenVerifier implements TokenVerifier {
  #keys: Map<string, WebCryptoKey> | null = null;
  #fetchedAtMs = 0;

  constructor(
    private readonly supabaseUrl: string,
    private readonly nowMs: () => number,
    private readonly fetchImpl: FetchLike = defaultFetch,
    /** JWKS cache lifetime; a token with an unknown kid forces one refetch. */
    private readonly cacheMs = 10 * 60 * 1000,
  ) {}

  async #loadKeys(force: boolean): Promise<Map<string, WebCryptoKey>> {
    if (this.#keys && !force && this.nowMs() - this.#fetchedAtMs < this.cacheMs) return this.#keys;
    const response = await this.fetchImpl(`${this.supabaseUrl.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`, { method: 'GET' });
    if (!response.ok) throw new Error(`JWKS fetch failed with HTTP ${response.status}`);
    const body = (await response.json()) as { keys?: Jwk[] };
    const keys = new Map<string, WebCryptoKey>();
    for (const jwk of body.keys ?? []) {
      if (!jwk.kid) continue;
      if (jwk.kty === 'EC' && jwk.crv === 'P-256') {
        keys.set(jwk.kid, await globalThis.crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true } as never, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
      } else if (jwk.kty === 'RSA') {
        keys.set(jwk.kid, await globalThis.crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, ext: true } as never, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
      }
    }
    this.#keys = keys;
    this.#fetchedAtMs = this.nowMs();
    return keys;
  }

  async verify(accessToken: string): Promise<VerifiedClaims | null> {
    const parts = accessToken.split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts as [string, string, string];
    const header = b64urlJson(h);
    const claims = b64urlJson(p);
    if (!header || !claims || typeof header.kid !== 'string') return null;
    const algorithm = header.alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : header.alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5' } : null;
    if (algorithm === null) return null;
    let keys = await this.#loadKeys(false);
    if (!keys.has(header.kid)) keys = await this.#loadKeys(true);
    const key = keys.get(header.kid);
    if (!key) return null;
    let signature: Uint8Array<ArrayBuffer>;
    try {
      signature = b64urlBytes(s);
    } catch {
      return null;
    }
    const valid = await globalThis.crypto.subtle.verify(algorithm, key, signature, new TextEncoder().encode(`${h}.${p}`));
    if (!valid) return null;
    const exp = claims.exp;
    if (typeof exp !== 'number' || exp * 1000 <= this.nowMs()) return null;
    const aud = claims.aud;
    if (!(aud === 'authenticated' || (Array.isArray(aud) && aud.includes('authenticated')))) return null;
    const sub = claims.sub;
    const sessionId = claims.session_id;
    if (typeof sub !== 'string' || !UUID.test(sub) || typeof sessionId !== 'string' || !UUID.test(sessionId)) return null;
    const amr = Array.isArray(claims.amr) ? (claims.amr as { method?: unknown }[]).map((m) => (typeof m?.method === 'string' ? m.method : '')).filter(Boolean) : [];
    return {
      userId: sub,
      sessionId,
      aal: claims.aal === 'aal2' ? 'aal2' : 'aal1',
      email: typeof claims.email === 'string' ? claims.email : null,
      expiresAt: instantFromEpochMs(exp * 1000),
      methods: amr,
    };
  }
}
