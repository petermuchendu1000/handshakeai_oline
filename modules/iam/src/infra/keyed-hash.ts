/**
 * KeyedHasher over WebCrypto (10 §2.2 hash conventions): HMAC-SHA-256(IAM_HASH_PEPPER, "<purpose>:<value>").
 * The purpose prefix keeps a hash of an email from ever equalling a hash of an IP or a code.
 */
import type { KeyedHasher } from '../domain/ports';

type WebCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

export class HmacKeyedHasher implements KeyedHasher {
  readonly #key: Promise<WebCryptoKey>;

  constructor(pepper: string) {
    if (pepper.length < 32) throw new Error('IAM_HASH_PEPPER must be at least 32 characters');
    this.#key = globalThis.crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }

  async hash(purpose: Parameters<KeyedHasher['hash']>[0], value: string): Promise<string> {
    const mac = await globalThis.crypto.subtle.sign('HMAC', await this.#key, new TextEncoder().encode(`${purpose}:${value}`));
    return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  }
}
