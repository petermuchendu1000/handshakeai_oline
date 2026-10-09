/**
 * Inbound email (22 §4.8): reply-route addresses, quoted-history stripping and the spam score of the static route.
 * Pure.
 */
export const INBOUND_DOMAIN = 'in.pantheonsai.com';
export const STATIC_SUPPORT_ADDRESS = `support@${INBOUND_DOMAIN}`;
export const MAX_INBOUND_TEXT = 20000;

/** `r-<token>@in.pantheonsai.com` → token; null for any other address. */
export function replyTokenFrom(address: string): string | null {
  const m = /^r-([A-Za-z0-9_-]{16,128})@in\.pantheonsai\.com$/i.exec(address.trim().replace(/^.*<|>$/g, ''));
  return m ? (m[1] as string) : null;
}

export function replyAddress(token: string): string {
  return `r-${token}@${INBOUND_DOMAIN}`;
}

/** Bare lower-cased address from `Name <a@b>`. */
export function bareAddress(value: string): string {
  const m = /<([^>]+)>/.exec(value);
  return (m ? (m[1] as string) : value).trim().toLowerCase();
}

/** Removes quoted history: lines from the first "On … wrote:" or "-----Original Message-----", and `>` lines. */
export function stripQuotedHistory(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line) || /^From: .+$/.test(line) && out.length > 0 && out[out.length - 1] === '') break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export type AuthResult = 'pass' | 'fail' | 'gray' | 'processing_failed' | 'unknown';

/**
 * Spam score of an inbound message from the receiving server's authentication results. Resend inbound gives SPF,
 * DKIM and DMARC results and no spam score (Resend receiving API, checked 9 Oct 2026), so the score is
 * `2 × (dmarc fail) + (spf fail) + (dkim fail)`; the static route rejects above its threshold.
 * [decided in build: 22 names a spam score the provider does not supply.]
 */
export function spamScore(auth: { spf?: AuthResult; dkim?: AuthResult; dmarc?: AuthResult } | null): number {
  if (!auth) return 0;
  return (auth.dmarc === 'fail' ? 2 : 0) + (auth.spf === 'fail' ? 1 : 0) + (auth.dkim === 'fail' ? 1 : 0);
}

/** Plain text from HTML when the message has no text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}
