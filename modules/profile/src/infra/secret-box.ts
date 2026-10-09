/**
 * `SecretBox` (00 §14, ADR-0017): credential numbers are envelope-encrypted (a fresh AES-256-GCM data key per value,
 * wrapped with AES-KW under the active PII KEK `KEK_PII_V<n>`) and keyed-hashed for duplicate detection (HMAC-SHA-256
 * with the credential-number pepper). Ciphertext layout (version 1):
 *   0x01 | kek id length (1 byte) | kek id (ASCII) | wrapped DEK (40 bytes) | IV (12 bytes) | AES-GCM ciphertext+tag
 * A missing KEK or pepper fails closed (the adapter refuses to construct).
 */
import type { SecretBox } from '../domain/ports';

const enc = new TextEncoder();
const dec = new TextDecoder();

function fromBase64(text: string): Uint8Array {
  const binary = atob(text.trim());
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function buf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export class WebCryptoSecretBox implements SecretBox {
  readonly #keks = new Map<string, Uint8Array>();
  readonly #active: string;
  readonly #pepper: Uint8Array;

  /** `secrets`: `KEK_PII_V<n>` (base64 256-bit keys) and the pepper (≥ 32 characters). */
  constructor(secrets: Readonly<Record<string, string | undefined>>, pepper: string) {
    for (const [name, value] of Object.entries(secrets)) {
      const m = /^KEK_PII_V(\d+)$/.exec(name);
      if (!m || !value) continue;
      const raw = fromBase64(value);
      if (raw.byteLength !== 32) throw new Error(`${name} must be a 256-bit key`);
      this.#keks.set(`kek_pii_v${m[1]}`, raw);
    }
    const versions = [...this.#keks.keys()].map((k) => Number(k.slice('kek_pii_v'.length)));
    if (versions.length === 0) throw new Error('No KEK_PII_V<n> configured (fails closed)');
    if (pepper.length < 32) throw new Error('The credential-number pepper must be at least 32 characters (fails closed)');
    this.#active = `kek_pii_v${Math.max(...versions)}`;
    this.#pepper = enc.encode(pepper);
  }

  async #kek(id: string, usage: 'wrapKey' | 'unwrapKey') {
    const raw = this.#keks.get(id);
    if (!raw) throw new Error(`KEK ${id} is not configured (fails closed)`);
    return crypto.subtle.importKey('raw', buf(raw), 'AES-KW', false, [usage]);
  }

  async encrypt(plaintext: string): Promise<Uint8Array> {
    const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, enc.encode(plaintext)));
    const wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', dek, await this.#kek(this.#active, 'wrapKey'), 'AES-KW'));
    const kekId = enc.encode(this.#active);
    const out = new Uint8Array(1 + 1 + kekId.length + wrapped.length + iv.length + ct.length);
    let o = 0;
    out[o++] = 1;
    out[o++] = kekId.length;
    out.set(kekId, o);
    o += kekId.length;
    out.set(wrapped, o);
    o += wrapped.length;
    out.set(iv, o);
    o += iv.length;
    out.set(ct, o);
    return out;
  }

  async decrypt(ciphertext: Uint8Array): Promise<string> {
    if (ciphertext[0] !== 1) throw new Error('Unknown ciphertext version');
    const idLen = ciphertext[1] as number;
    const kekId = dec.decode(ciphertext.subarray(2, 2 + idLen));
    let o = 2 + idLen;
    const wrapped = ciphertext.subarray(o, o + 40);
    o += 40;
    const iv = ciphertext.subarray(o, o + 12);
    o += 12;
    const dek = await crypto.subtle.unwrapKey('raw', buf(wrapped), await this.#kek(kekId, 'unwrapKey'), 'AES-KW', 'AES-GCM', false, ['decrypt']);
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(iv) }, dek, buf(ciphertext.subarray(o))));
  }

  async hmac(text: string): Promise<string> {
    const key = await crypto.subtle.importKey('raw', buf(this.#pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
    return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(bytes)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}
