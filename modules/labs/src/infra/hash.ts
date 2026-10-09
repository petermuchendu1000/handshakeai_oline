/** SHA-256 hex over UTF-8 text or bytes with WebCrypto (Workers and Node 22). */
import type { Sha256Port } from '../domain/ports';

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return toHex(await crypto.subtle.digest('SHA-256', copy));
}

export const webCryptoSha256: Sha256Port = { hex: sha256Hex, hexBytes: sha256HexBytes };
