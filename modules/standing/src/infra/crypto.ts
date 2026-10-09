/** WebCrypto SHA-256 (Workers and Node 22), injected into the pure chain functions. */
import type { Sha256Hex } from '../domain/chain';

export const webSha256Hex: Sha256Hex = async (text) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
};
