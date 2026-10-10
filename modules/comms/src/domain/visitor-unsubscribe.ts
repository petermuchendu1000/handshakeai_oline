/**
 * One-click unsubscribe tokens for VISITOR recipients (22 §4.9 item 3; RFC 8058).
 *
 * `domain/tokens.ts` signs a claim over a user id, which only an account holder has. A visitor — someone on the
 * M-19 panel waitlist or a 23 topic list — has no account and no user id, so until now `composeEmail` attached no
 * unsubscribe link and no `List-Unsubscribe` header to their mail at all. That is a promise we make in copy and a
 * marketing-email requirement (RFC 8058), so a visitor needs a token of their own.
 *
 * The claim is the delivery ADDRESS and the message CATEGORY, signed with the same comms unsubscribe key. The
 * address is in the token because that is the only thing comms knows about a visitor that identifies the mail it
 * sent them; the token is therefore a bearer credential and carries the same care as the account-holder one (it
 * goes only into that one message, never into a log, a page or an event). Format, mirroring `tokens.ts`:
 *
 *   v1.<base64url(address + "\n" + category)>.<base64url(HMAC-SHA-256 over the first two parts)>
 *
 * The `v1.` prefix keeps the two token shapes apart, so a visitor token can never be read as a user token and the
 * routes cannot confuse them.
 */
import { base64UrlToBytes, bytesToBase64Url, hmacSha256, timingSafeEqual } from './crypto';

export interface VisitorUnsubscribeClaim {
  /** The address the message was sent to, normalised to lower case. */
  readonly address: string;
  readonly category: string;
}

const PREFIX = 'v1';

export function normaliseAddress(address: string): string {
  return address.trim().toLowerCase();
}

export async function signVisitorUnsubscribeToken(key: Uint8Array, claim: VisitorUnsubscribeClaim): Promise<string> {
  const body = bytesToBase64Url(new TextEncoder().encode(`${normaliseAddress(claim.address)}\n${claim.category}`));
  const signed = `${PREFIX}.${body}`;
  return `${signed}.${bytesToBase64Url(await hmacSha256(key, signed))}`;
}

/** The claim, or null for anything that is not a well-formed, correctly signed visitor token. */
export async function verifyVisitorUnsubscribeToken(key: Uint8Array, token: string): Promise<VisitorUnsubscribeClaim | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [prefix, body, mac] = parts as [string, string, string];
  if (prefix !== PREFIX || body.length === 0 || mac.length === 0) return null;
  const expected = bytesToBase64Url(await hmacSha256(key, `${prefix}.${body}`));
  if (!timingSafeEqual(mac, expected)) return null;
  let text: string;
  try {
    text = new TextDecoder().decode(base64UrlToBytes(body));
  } catch {
    return null;
  }
  const [address, category] = text.split('\n');
  if (!address || !category || !address.includes('@')) return null;
  return { address, category };
}
