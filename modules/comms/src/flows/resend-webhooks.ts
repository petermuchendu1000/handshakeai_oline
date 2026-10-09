/**
 * Resend webhook ingest (22 §4.3, §4.8; ACL over Resend). Routes: `/api/webhooks/resend` (email.* status events) and
 * `/api/webhooks/resend/inbound` (`email.received` on in.pantheonsai.com). Both are Svix-signed (`svix-id`,
 * `svix-timestamp`, `svix-signature`; Resend docs checked 9 Oct 2026); the signature is verified before parsing.
 *
 * The `email.received` webhook carries metadata only: the body is fetched from the Receiving API
 * (`GET /emails/receiving/{id}`) outside any transaction, the quoted history stripped and the sender hashed with
 * 10's keyed hash before the command runs.
 */
import { fail, ok, type Result } from '@pantheons/kernel';
import { ApplyProviderStatus } from '../commands/apply-provider-status';
import { ReceiveInboundEmail } from '../commands/receive-inbound-email';
import { ReceiveProviderWebhook } from '../commands/receive-provider-webhook';
import { bareAddress, htmlToText, INBOUND_DOMAIN, replyTokenFrom, spamScore, STATIC_SUPPORT_ADDRESS, stripQuotedHistory } from '../domain/inbound';
import { sha256Hex } from '../domain/render';
import { COMMS_ERRORS } from '../domain/errors';
import { verifySignature } from '../domain/svix';
import { commsSystem, nowSeconds, type CommsRuntime } from './runtime';

export type IngestOutcome =
  | { readonly status: 200; readonly result: string }
  | { readonly status: 400 | 401; readonly reason: string }
  | { readonly status: 503; readonly reason: string };

export interface IngestInput {
  readonly endpoint: '/api/webhooks/resend' | '/api/webhooks/resend/inbound';
  readonly headers: { readonly id: string | null; readonly timestamp: string | null; readonly signature: string | null };
  readonly body: string;
  readonly correlationId: string;
}

export async function ingestResendWebhook(rt: CommsRuntime, input: IngestInput): Promise<IngestOutcome> {
  if (rt.resendWebhookSecret === null) return { status: 503, reason: 'webhook_secret_not_configured' };
  const verdict = await verifySignature({ secret: rt.resendWebhookSecret, id: input.headers.id, timestamp: input.headers.timestamp, signatureHeader: input.headers.signature, body: input.body, nowSeconds: nowSeconds(rt.clock) });
  if (verdict !== 'valid') return { status: 401, reason: verdict };
  let payload: Record<string, unknown>;
  try {
    const json: unknown = JSON.parse(input.body);
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return { status: 400, reason: 'body_not_object' };
    payload = json as Record<string, unknown>;
  } catch {
    return { status: 400, reason: 'body_not_json' };
  }
  const type = typeof payload['type'] === 'string' ? payload['type'] : null;
  const system = commsSystem('comms.resend_webhooks', input.correlationId);
  const stored = await rt.command(ReceiveProviderWebhook, system, { endpoint: input.endpoint, providerEventId: input.headers.id ?? '', providerEventType: type, rawBodySha256: await sha256Hex(input.body), payload });
  if (!stored.ok) return { status: 503, reason: stored.error.code };
  if (stored.value.duplicate) return { status: 200, result: 'duplicate' };
  if (type === 'email.received') {
    const r = await processInbound(rt, stored.value.webhookInboxId, payload, input.correlationId);
    return r.ok ? { status: 200, result: r.value } : { status: 503, reason: r.error.code };
  }
  const applied = await rt.command(ApplyProviderStatus, system, { webhookInboxId: stored.value.webhookInboxId, providerEventId: input.headers.id ?? '' });
  return applied.ok ? { status: 200, result: applied.value.applied } : { status: 503, reason: applied.error.code };
}

/** The root Message-ID of a thread: first of References, else In-Reply-To, else the message's own id. */
export function rootMessageId(email: { messageId: string | null; inReplyTo: string | null; references: string | null }): string | null {
  const first = (email.references ?? '').split(/\s+/).find((x) => x.trim().length > 0);
  return first ?? email.inReplyTo ?? email.messageId;
}

async function processInbound(rt: CommsRuntime, webhookInboxId: string, payload: Record<string, unknown>, correlationId: string): Promise<Result<string>> {
  const data = (payload['data'] ?? {}) as { email_id?: unknown; created_at?: unknown };
  const emailId = typeof data.email_id === 'string' ? data.email_id : null;
  if (emailId === null) return ok('no_email_id');
  const email = await rt.resend.getReceivedEmail(emailId);
  if (email === null) return fail(COMMS_ERRORS.providerUnavailable);
  const recipients = email.to.map((a) => bareAddress(a).toLowerCase());
  const token = recipients.map(replyTokenFrom).find((t): t is string => t !== null) ?? null;
  const toStatic = recipients.includes(STATIC_SUPPORT_ADDRESS) || recipients.some((a) => a === `support@${INBOUND_DOMAIN}`);
  const from = bareAddress(email.from).toLowerCase();
  const text = stripQuotedHistory(email.text ?? (email.html ? htmlToText(email.html) : ''));
  const root = rootMessageId(email);
  const receivedAt = typeof payload['created_at'] === 'string' && !Number.isNaN(Date.parse(payload['created_at'])) ? new Date(payload['created_at']).toISOString() : rt.clock.now();
  const system = commsSystem('comms.resend_webhooks', correlationId);
  const r = await rt.command(ReceiveInboundEmail, system, {
    webhookInboxId,
    replyTokenSha256: token === null ? null : await sha256Hex(token),
    toStatic,
    fromAddressSha256: await rt.hasher.hash(from),
    threadKey: root === null ? null : await sha256Hex(root.trim().toLowerCase()),
    textBody: text,
    sizeBytes: email.sizeBytes,
    spamScore: spamScore(email.authentication),
    receivedAt,
  });
  if (!r.ok) return r;
  if (r.value.sendAutoReply) {
    const subject = email.subject ? `Re: ${email.subject}`.slice(0, 200) : 'We could not deliver your reply';
    const textBody = [
      'We could not add your email to a support conversation. This can happen when a reply comes from a different address, or after a conversation has closed.',
      '',
      `To continue, sign in and reply from the conversation in Help: ${rt.origins.app}/help/tickets`,
      `Or contact a person: ${rt.origins.app}/help/contact`,
      '',
      'This is an automatic reply. We send at most one a day.',
    ].join('\n');
    try {
      await rt.email.send({ from: rt.emailFrom, to: [from], subject, text: textBody, html: `<p>${textBody.split('\n').filter(Boolean).join('</p><p>')}</p>`, idempotencyKey: `inbound-autoreply:${r.value.inboundMessageId}`, headers: { 'Auto-Submitted': 'auto-replied' } });
    } catch {
      // Best effort: the inbound row is already stored; a lost auto-reply is not retried.
    }
  }
  return ok(r.value.status);
}
