/**
 * Keyed hashing and waitlist tokens (14 §2.2 `email_hmac`, `confirm_token_sha256`): HMAC-SHA-256 with the server
 * pepper (WebCrypto, Workers and Node 22). A token is `<subscription id>.<mac>`; only its SHA-256 is stored.
 */
import type { KeyedHasher, WaitlistTokens } from '../flows/ports';

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export class HmacKeyedHasher implements KeyedHasher {
  #key: Promise<Awaited<ReturnType<typeof crypto.subtle.importKey>>>;
  constructor(pepper: string) {
    if (pepper.length < 32) throw new Error('The staffing pepper must be at least 32 characters');
    this.#key = crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }
  async hash(purpose: string, value: string): Promise<string> {
    return hex(await crypto.subtle.sign('HMAC', await this.#key, enc.encode(`${purpose}:${value}`)));
  }
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class HmacWaitlistTokens implements WaitlistTokens {
  constructor(private readonly hasher: KeyedHasher) {}
  async confirmToken(id: string): Promise<string> {
    return `${id}.${await this.hasher.hash('waitlist-confirm', id)}`;
  }
  async unsubscribeToken(id: string): Promise<string> {
    return `${id}.${await this.hasher.hash('waitlist-unsubscribe', id)}`;
  }
  async verify(token: string, purpose: 'confirm' | 'unsubscribe'): Promise<string | null> {
    const [id, mac] = token.split('.');
    if (!id || !mac || !UUID.test(id)) return null;
    const expected = purpose === 'confirm' ? await this.confirmToken(id) : await this.unsubscribeToken(id);
    // Constant-time comparison of equal-length strings.
    if (expected.length !== token.length) return null;
    let diff = 0;
    for (let i = 0; i < token.length; i += 1) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0 ? id : null;
  }
}

/** Cloudflare Turnstile siteverify (14 §8): unavailable is not passed (no silent accept). */
export function turnstileBotCheck(secret: string | undefined, fetchFn: typeof fetch = fetch) {
  return {
    async verify(token: string | null, remoteIp: string | null): Promise<'passed' | 'failed' | 'unavailable'> {
      if (!secret) return 'unavailable';
      if (!token) return 'failed';
      try {
        const body = new URLSearchParams({ secret, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) });
        const r = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
        if (!r.ok) return 'unavailable';
        return ((await r.json()) as { success?: boolean }).success ? 'passed' : 'failed';
      } catch {
        return 'unavailable';
      }
    },
  };
}
