/** SHA-256 (lowercase hex) via WebCrypto; pure given the input. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
