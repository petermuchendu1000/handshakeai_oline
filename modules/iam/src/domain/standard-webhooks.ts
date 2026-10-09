/**
 * Standard Webhooks signature check, as used by the Supabase Auth Send Email Hook (Supabase docs, checked 8 Oct
 * 2026: the secret is configured as `v1,whsec_<base64>` and verified with the `standardwebhooks` scheme).
 *   signed content = `${webhook-id}.${webhook-timestamp}.${raw body}`
 *   signature      = base64(HMAC-SHA256(base64decode(secret without "v1,whsec_"), signed content))
 *   header         = `webhook-signature: v1,<signature>[ v1,<signature>…]` (several during a rotation)
 * Timestamps outside ±5 minutes are refused (replay guard). WebCrypto only.
 */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export type WebhookVerification = 'valid' | 'missing_headers' | 'stale' | 'bad_signature' | 'bad_secret';

function base64ToBytes(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export async function signStandardWebhook(secret: string, id: string, timestampSeconds: number, body: string): Promise<string> {
  const keyBytes = base64ToBytes(secret.replace(/^v1,/, '').replace(/^whsec_/, ''));
  if (keyBytes === null) throw new Error('webhook secret is not base64');
  const key = await globalThis.crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestampSeconds}.${body}`));
  return `v1,${bytesToBase64(new Uint8Array(mac))}`;
}

export async function verifyStandardWebhook(input: {
  readonly secret: string;
  readonly id: string | null;
  readonly timestamp: string | null;
  readonly signatureHeader: string | null;
  readonly body: string;
  readonly nowSeconds: number;
}): Promise<WebhookVerification> {
  if (!input.id || !input.timestamp || !input.signatureHeader) return 'missing_headers';
  const ts = Number(input.timestamp);
  if (!Number.isInteger(ts) || Math.abs(input.nowSeconds - ts) > WEBHOOK_TOLERANCE_SECONDS) return 'stale';
  let expected: string;
  try {
    expected = await signStandardWebhook(input.secret, input.id, ts, input.body);
  } catch {
    return 'bad_secret';
  }
  const expectedBytes = new TextEncoder().encode(expected);
  for (const candidate of input.signatureHeader.split(' ')) {
    const bytes = new TextEncoder().encode(candidate.trim());
    if (bytes.length !== expectedBytes.length) continue;
    let diff = 0;
    for (let i = 0; i < bytes.length; i += 1) diff |= (bytes[i] ?? 0) ^ (expectedBytes[i] ?? 0);
    if (diff === 0) return 'valid';
  }
  return 'bad_signature';
}
