/**
 * One-click unsubscribe tokens (22 §4.9 item 3, RFC 8058): `base64url(user.category.channel).base64url(HMAC)`,
 * signed with the comms unsubscribe secret. Pure given the key.
 */
import { base64UrlToBytes, bytesToBase64Url, hmacSha256, timingSafeEqual } from './crypto';

export interface UnsubscribeClaim {
  readonly userId: string;
  readonly category: string;
  readonly channel: 'email' | 'sms' | 'push';
}

export async function signUnsubscribeToken(key: Uint8Array, claim: UnsubscribeClaim): Promise<string> {
  const body = bytesToBase64Url(new TextEncoder().encode(`${claim.userId}.${claim.category}.${claim.channel}`));
  return `${body}.${bytesToBase64Url(await hmacSha256(key, body))}`;
}

export async function verifyUnsubscribeToken(key: Uint8Array, token: string): Promise<UnsubscribeClaim | null> {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = bytesToBase64Url(await hmacSha256(key, body));
  if (!timingSafeEqual(mac, expected)) return null;
  let text: string;
  try {
    text = new TextDecoder().decode(base64UrlToBytes(body));
  } catch {
    return null;
  }
  const [userId, category, channel] = text.split('.');
  if (!userId || !category || (channel !== 'email' && channel !== 'sms' && channel !== 'push')) return null;
  return { userId, category, channel };
}
