/**
 * Runtime implementations of the kernel's ambient ports for Workers and Node: the system clock,
 * UUIDv7 IDs from WebCrypto, AES-KW key wrapping (ADR-0017) and Ed25519 signing (ADR-0018).
 */
import {
  instantFromEpochMs,
  uuidV7FromParts,
  webCryptoRandom,
  type ArtifactSigner,
  type Clock,
  type IdGenerator,
  type Instant,
  type KekFamily,
  type KeyWrapPort,
  type SigningPurpose,
  type Uuid,
} from '@pantheons/kernel';

export const systemClock: Clock = { now: (): Instant => instantFromEpochMs(Date.now()) };

export const webCryptoIds: IdGenerator = { newId: (): Uuid => uuidV7FromParts(Date.now(), webCryptoRandom.bytes(10)) };

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.trim());
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * WebCrypto takes `BufferSource`, which under the DOM lib (the web app's) excludes views over a
 * `SharedArrayBuffer`; port inputs are `Uint8Array<ArrayBufferLike>`. Copy into a plain ArrayBuffer when needed.
 */
function bufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return bytes.buffer instanceof ArrayBuffer ? (bytes as Uint8Array<ArrayBuffer>) : new Uint8Array(bytes);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return fromBase64(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '='));
}

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
type SubtleCrypto = typeof globalThis.crypto.subtle;

/**
 * KEKs come from Worker secrets named `KEK_PII_V<n>` / `KEK_SECRETS_V<n>` (ADR-0017 decision 2), each a
 * base64 256-bit key [decided in build: base64 raw key encoding; ADR-0017 names the secrets, not their
 * encoding]. KEK ids are `kek_pii_v<n>` / `kek_secrets_v<n>`; the highest version is active. A missing KEK
 * fails closed.
 */
export class WebCryptoKeyWrap implements KeyWrapPort {
  readonly #keks = new Map<string, Uint8Array<ArrayBuffer>>();

  constructor(secrets: Readonly<Record<string, string | undefined>>) {
    for (const [name, value] of Object.entries(secrets)) {
      const m = /^KEK_(PII|SECRETS)_V(\d+)$/.exec(name);
      if (!m || value === undefined) continue;
      const raw = fromBase64(value);
      if (raw.byteLength !== 32) throw new Error(`${name} must be a 256-bit key`);
      this.#keks.set(`kek_${(m[1] ?? '').toLowerCase()}_v${m[2]}`, raw);
    }
  }

  activeKekId(family: KekFamily): string {
    const versions = [...this.#keks.keys()]
      .map((id) => new RegExp(`^kek_${family}_v(\\d+)$`).exec(id))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => Number(m[1]));
    if (versions.length === 0) throw new Error(`No KEK configured for ${family} (fails closed)`);
    return `kek_${family}_v${Math.max(...versions)}`;
  }

  async #kek(kekId: string, usage: 'wrapKey' | 'unwrapKey') {
    const raw = this.#keks.get(kekId);
    if (!raw) throw new Error(`KEK ${kekId} is not configured (fails closed)`);
    return subtle().importKey('raw', raw, 'AES-KW', false, [usage]);
  }

  async wrap(kekId: string, dek: Uint8Array): Promise<Uint8Array> {
    const key = await subtle().importKey('raw', bufferSource(dek), 'AES-GCM', true, ['encrypt', 'decrypt']);
    return new Uint8Array(await subtle().wrapKey('raw', key, await this.#kek(kekId, 'wrapKey'), 'AES-KW'));
  }

  async unwrap(kekId: string, wrappedDek: Uint8Array): Promise<Uint8Array> {
    const key = await subtle().unwrapKey('raw', bufferSource(wrappedDek), await this.#kek(kekId, 'unwrapKey'), 'AES-KW', 'AES-GCM', true, ['encrypt', 'decrypt']);
    return new Uint8Array(await subtle().exportKey('raw', key));
  }
}

export interface SigningKeySource {
  /** The active key ref and its PKCS#8 private key (base64) for a purpose, from `<PURPOSE>_SIGNING_KEY_<key_ref>`. */
  active(purpose: SigningPurpose): { keyRef: string; pkcs8Base64: string };
  /** Raw 32-byte Ed25519 public key (base64) of any registered key, from `platform.signing_keys`. */
  publicKey(keyRef: string): Promise<string | null>;
}

/**
 * Ed25519 signatures (ADR-0018 decision 3) as base64url [decided in build: PKCS#8 private keys and
 * base64url signatures; ADR-0018 fixes the algorithm and the secret names, not the encodings].
 */
export class Ed25519ArtifactSigner implements ArtifactSigner {
  constructor(private readonly keys: SigningKeySource) {}

  async sign(purpose: SigningPurpose, payload: Uint8Array | string): Promise<{ keyRef: string; signature: string }> {
    const { keyRef, pkcs8Base64 } = this.keys.active(purpose);
    const key = await subtle().importKey('pkcs8', fromBase64(pkcs8Base64), { name: 'Ed25519' }, false, ['sign']);
    const data = typeof payload === 'string' ? new TextEncoder().encode(payload) : bufferSource(payload);
    return { keyRef, signature: toBase64Url(new Uint8Array(await subtle().sign({ name: 'Ed25519' }, key, data))) };
  }

  async verify(keyRef: string, payload: Uint8Array | string, signature: string): Promise<boolean> {
    const publicKey = await this.keys.publicKey(keyRef);
    if (publicKey === null) return false;
    const key = await subtle().importKey('raw', fromBase64(publicKey), { name: 'Ed25519' }, false, ['verify']);
    const data = typeof payload === 'string' ? new TextEncoder().encode(payload) : bufferSource(payload);
    return subtle().verify({ name: 'Ed25519' }, key, fromBase64Url(signature), data);
  }
}
