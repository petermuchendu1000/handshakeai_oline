/**
 * Resend REST calls beyond sending (22 §4.3, §4.8), checked against Resend's docs on 9 Oct 2026:
 * - `GET https://api.resend.com/emails/receiving/{id}`: a received email (from, to, subject, text, html, headers,
 *   message_id, attachments). Webhooks for `email.received` carry metadata only.
 * - `GET https://api.resend.com/emails/{id}`: a sent email with `last_event`.
 * Errors carry status only (33 §8.2).
 */
import type { ReceivedEmail, ResendApi } from '../domain/ports';

type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const AUTH = new Set(['pass', 'fail', 'gray', 'processing_failed', 'unknown']);
type Auth = NonNullable<ReceivedEmail['authentication']>['spf'];

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function header(headers: unknown, name: string): string | null {
  if (headers === null || typeof headers !== 'object') return null;
  if (Array.isArray(headers)) {
    const h = headers.find((x: unknown) => typeof x === 'object' && x !== null && String((x as { name?: unknown }).name ?? '').toLowerCase() === name);
    return h ? str((h as { value?: unknown }).value) : null;
  }
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) if (k.toLowerCase() === name) return str(v);
  return null;
}

function auth(v: unknown): Auth {
  const s = typeof v === 'string' ? v : typeof v === 'object' && v !== null && typeof (v as { result?: unknown }).result === 'string' ? (v as { result: string }).result : null;
  return s !== null && AUTH.has(s) ? (s as Auth) : undefined;
}

export class ResendRestApi implements ResendApi {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getReceivedEmail(id: string): Promise<ReceivedEmail | null> {
    const res = await this.fetchImpl(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${this.apiKey}` } });
    if (res.status === 404) return null;
    if (!res.ok) throw Object.assign(new Error(`resend.get_received_email failed with HTTP ${res.status}`), { status: res.status, retryable: res.status === 429 || res.status >= 500 });
    const b = (await res.json()) as Record<string, unknown>;
    const to = Array.isArray(b['to']) ? b['to'].filter((x): x is string => typeof x === 'string') : typeof b['to'] === 'string' ? [b['to']] : [];
    const text = str(b['text']);
    const html = str(b['html']);
    const a = (b['authentication'] ?? null) as Record<string, unknown> | null;
    const spf = a ? auth(a['spf']) : undefined;
    const dkim = a ? auth(a['dkim']) : undefined;
    const dmarc = a ? auth(a['dmarc']) : undefined;
    return {
      id,
      from: str(b['from']) ?? '',
      to,
      subject: str(b['subject']),
      text,
      html,
      messageId: str(b['message_id']) ?? header(b['headers'], 'message-id'),
      inReplyTo: header(b['headers'], 'in-reply-to'),
      references: header(b['headers'], 'references'),
      authentication: a ? { ...(spf ? { spf } : {}), ...(dkim ? { dkim } : {}), ...(dmarc ? { dmarc } : {}) } : null,
      attachmentCount: Array.isArray(b['attachments']) ? b['attachments'].length : 0,
      sizeBytes: (text?.length ?? 0) + (html?.length ?? 0),
    };
  }

  async getSentEmailStatus(providerMessageId: string): Promise<string | null> {
    const res = await this.fetchImpl(`https://api.resend.com/emails/${encodeURIComponent(providerMessageId)}`, { headers: { Authorization: `Bearer ${this.apiKey}` } });
    if (res.status === 404) return null;
    if (!res.ok) throw Object.assign(new Error(`resend.get_email failed with HTTP ${res.status}`), { status: res.status });
    const b = (await res.json()) as { last_event?: unknown };
    return str(b.last_event);
  }
}

/** Outbound lab webhook POST with a hard timeout (22 §4.6). */
export class FetchWebhookSender {
  async post(url: string, headers: Readonly<Record<string, string>>, body: string, timeoutMs: number) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await globalThis.fetch(url, { method: 'POST', headers: { ...headers }, body, signal: controller.signal, redirect: 'manual' });
      const excerpt = (await res.text().catch(() => '')).slice(0, 200) || null;
      return { statusCode: res.status, errorClass: null, durationMs: Date.now() - started, excerpt };
    } catch (error) {
      const msg = error instanceof Error ? `${error.name} ${error.message} ${String((error as { cause?: unknown }).cause ?? '')}` : '';
      const errorClass = /abort/i.test(msg) ? ('timeout' as const) : /ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(msg) ? ('dns' as const) : /certificate|TLS|SSL/i.test(msg) ? ('tls' as const) : ('connection' as const);
      return { statusCode: null, errorClass, durationMs: Date.now() - started, excerpt: null };
    } finally {
      clearTimeout(timer);
    }
  }
}
