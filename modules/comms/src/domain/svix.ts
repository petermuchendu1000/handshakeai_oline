/**
 * Standard Webhooks / Svix signatures (Resend webhooks are Svix-signed: `svix-id`, `svix-timestamp`,
 * `svix-signature`; Resend docs checked 9 Oct 2026). The same scheme signs our outbound lab webhooks (22 §4.6):
 * `v1,<base64 HMAC-SHA256(secret, "<id>.<timestamp>.<body>")>`, the secret given as `whsec_<base64>`.
 */
import { base64ToBytes, bytesToBase64, hmacSha256, timingSafeEqual } from './crypto';

export const SIGNATURE_TOLERANCE_SECONDS = 300;

export function secretBytes(secret: string): Uint8Array {
  return base64ToBytes(secret.replace(/^whsec_/, ''));
}

export async function signPayload(secret: string, id: string, timestampSeconds: number, body: string): Promise<string> {
  return `v1,${bytesToBase64(await hmacSha256(secretBytes(secret), `${id}.${timestampSeconds}.${body}`))}`;
}

export type SignatureVerdict = 'valid' | 'missing_headers' | 'stale_timestamp' | 'bad_signature';

export async function verifySignature(input: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signatureHeader: string | null;
  body: string;
  nowSeconds: number;
}): Promise<SignatureVerdict> {
  if (!input.id || !input.timestamp || !input.signatureHeader) return 'missing_headers';
  const ts = Number(input.timestamp);
  if (!Number.isFinite(ts) || Math.abs(input.nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return 'stale_timestamp';
  const expected = await signPayload(input.secret, input.id, ts, input.body);
  const offered = input.signatureHeader.split(' ').filter((s) => s.startsWith('v1,'));
  return offered.some((s) => timingSafeEqual(s, expected)) ? 'valid' : 'bad_signature';
}
