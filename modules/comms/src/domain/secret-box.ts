/**
 * Envelope encryption of lab webhook signing secrets (22 §2.2 `webhook_endpoints.secret_ciphertext`, ADR-0017):
 * a fresh AES-256-GCM data key per secret, wrapped by the active `secrets` KEK through KeyWrapPort. The AAD binds the
 * ciphertext to its row so a blob cannot be moved to another endpoint.
 *
 * Layout (version 1): `0x01 | kekIdLen (1) | kekId (utf8) | wrappedLen (2, BE) | wrappedDek | iv (12) | ciphertext+tag`.
 * [decided in build: ADR-0017 fixes the key hierarchy, not the byte layout; the KEK id travels inside the blob so a
 * previous secret stays readable after a KEK rotation.]
 */
import type { KeyWrapPort } from '@pantheons/kernel';
import { toArrayBuffer } from './crypto';

export function secretAad(endpointId: string): string {
  return `comms.webhook_endpoints.secret_ciphertext:${endpointId}`;
}

export async function sealSecret(keys: KeyWrapPort, endpointId: string, plaintext: string): Promise<{ ciphertext: Uint8Array; kekId: string }> {
  const kekId = keys.activeKekId('secrets');
  const dek = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await globalThis.crypto.subtle.importKey('raw', toArrayBuffer(dek), 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(new TextEncoder().encode(secretAad(endpointId))) }, key, toArrayBuffer(new TextEncoder().encode(plaintext))));
  const wrapped = await keys.wrap(kekId, dek);
  const kid = new TextEncoder().encode(kekId);
  const out = new Uint8Array(1 + 1 + kid.length + 2 + wrapped.length + iv.length + ct.length);
  let o = 0;
  out[o++] = 1;
  out[o++] = kid.length;
  out.set(kid, o);
  o += kid.length;
  out[o++] = (wrapped.length >> 8) & 0xff;
  out[o++] = wrapped.length & 0xff;
  out.set(wrapped, o);
  o += wrapped.length;
  out.set(iv, o);
  o += iv.length;
  out.set(ct, o);
  return { ciphertext: out, kekId };
}

export async function openSecret(keys: KeyWrapPort, endpointId: string, blob: Uint8Array): Promise<string> {
  if (blob[0] !== 1) throw new Error('COMMS.SECRET_FORMAT');
  let o = 1;
  const kidLen = blob[o++] ?? 0;
  const kekId = new TextDecoder().decode(blob.slice(o, o + kidLen));
  o += kidLen;
  const wrappedLen = ((blob[o] ?? 0) << 8) | (blob[o + 1] ?? 0);
  o += 2;
  const wrapped = blob.slice(o, o + wrappedLen);
  o += wrappedLen;
  const iv = blob.slice(o, o + 12);
  o += 12;
  const ct = blob.slice(o);
  const dek = await keys.unwrap(kekId, wrapped);
  const key = await globalThis.crypto.subtle.importKey('raw', toArrayBuffer(dek), 'AES-GCM', false, ['decrypt']);
  const pt = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(new TextEncoder().encode(secretAad(endpointId))) }, key, toArrayBuffer(ct));
  return new TextDecoder().decode(pt);
}

/** `whsec_` + base64 of 32 random bytes: the Standard Webhooks secret format labs paste into their verifier. */
export function newWebhookSecret(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `whsec_${btoa(bin)}`;
}
