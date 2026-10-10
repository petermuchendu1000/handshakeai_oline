/**
 * The email send loop (22 §3.2, §4.3, §4.4): claim due emails (DeliverMessage), wrap each stored body in the S-24
 * shell with its per-message parts, send through EmailPort (Resend; open and click tracking are off at the domain,
 * 22 §4.4), then record the outcome (RecordSendResults). The message id is the provider idempotency key.
 */
import type { Result } from '@pantheons/kernel';
import { DeliverMessage, type Sendable } from '../commands/deliver-message';
import { RecordSendResults } from '../commands/record-send-results';
import type { Category } from '../domain/catalogue';
import { replyAddress } from '../domain/inbound';
import { wrapEmail } from '../domain/render';
import { signUnsubscribeToken } from '../domain/tokens';
import { signVisitorUnsubscribeToken } from '../domain/visitor-unsubscribe';
import { commsSystem, type CommsRuntime } from './runtime';

const WHY: Readonly<Record<Category, string>> = {
  action_needed: 'You are receiving this because something on your account needs your action.',
  pay: 'You are receiving this because it concerns your pay on Pantheons AI.',
  standing: 'You are receiving this because it concerns your standing on Pantheons AI.',
  engagements: 'You are receiving this because you have an engagement on Pantheons AI.',
  offers_and_briefs: 'You are receiving this because you are matched to briefs on Pantheons AI.',
  referrals: 'You are receiving this because of a referral you made on Pantheons AI.',
  product_news: 'You are receiving this because you opted in to product news.',
  security: 'You are receiving this because it concerns the security of your Pantheons AI account.',
  account: 'You are receiving this because it concerns your Pantheons AI account.',
  support: 'You are receiving this because you contacted Pantheons AI support.',
  lab_delivery: 'You are receiving this because you are a member of a lab organisation on Pantheons AI.',
  lab_quality: 'You are receiving this because you are a member of a lab organisation on Pantheons AI.',
  lab_security: 'You are receiving this because you are a member of a lab organisation on Pantheons AI.',
  lab_billing: 'You are receiving this because you are a member of a lab organisation on Pantheons AI.',
  lab_project: 'You are receiving this because you are a member of a lab organisation on Pantheons AI.',
  staff_alert: 'You are receiving this because you are on the Pantheons AI operations rota.',
};

function whyFor(category: Category): string {
  return WHY[category];
}

/**
 * The host a recipient's links open on. A VISITOR has no account on the app host, so their links belong on the
 * public site — the same choice notify-core makes when it renders their CTA (`APP_ORIGINS.public`), so the body
 * and the shell now agree instead of pointing at two different hosts.
 */
function originFor(rt: CommsRuntime, kind: Sendable['recipientKind']): string {
  return kind === 'lab_member' ? rt.origins.labs : kind === 'staff' ? rt.origins.ops : kind === 'visitor' ? publicOrigin(rt) : rt.origins.app;
}

export interface ComposedEmail {
  readonly html: string;
  readonly text: string;
  readonly headers: Record<string, string>;
  readonly replyTo: string | undefined;
}

/**
 * The public site's origin, where a VISITOR's links live: a visitor has no app account, so their message's CTA is
 * rendered on `https://pantheonsai.com` (notify-core's `APP_ORIGINS.public`) and their unsubscribe link belongs on
 * the same host. `CommsOrigins` carries only `app`, `labs` and `ops`, so the public host is derived from the app
 * origin's own host table (`apps/web/src/server/surface.ts`): `app.`/`staging-app.` is the app label of the same
 * site, and `app.localhost` is the local one. A shape this does not recognise falls back to the apex.
 *
 * This is the one thing here that guesses rather than reads configuration. `CommsOrigins` should gain a `public`
 * field (owner: the composition root and `flows/runtime.ts`); this function then becomes `rt.origins.public`.
 */
export function publicOrigin(rt: CommsRuntime): string {
  try {
    const url = new URL(rt.origins.app);
    const host = url.host.replace(/^app\./, '').replace(/^staging-app\./, 'staging.');
    if (host === url.host) return 'https://pantheonsai.com';
    url.host = host;
    return url.origin;
  } catch {
    return 'https://pantheonsai.com';
  }
}

export async function composeEmail(rt: CommsRuntime, s: Sendable): Promise<ComposedEmail> {
  const origin = originFor(rt, s.recipientKind);
  const category = s.category as Category;
  let unsubscribeUrl: string | null = null;
  if (!s.isRights && s.recipientUserId !== null) {
    const token = await signUnsubscribeToken(rt.unsubscribeKey, { userId: s.recipientUserId, category, channel: 'email' });
    unsubscribeUrl = `${rt.origins.app}/unsubscribe?token=${encodeURIComponent(token)}`;
  } else if (!s.isRights && s.recipientUserId === null) {
    /*
     * A visitor (M-19 waitlist, 23 topic lists, M-23/M-32 acknowledgements) has no user id, so the account-holder
     * token cannot be signed for them. Until this branch existed, marketing email to non-account holders carried
     * neither an unsubscribe link nor the RFC 8058 header — a promise broken in copy and a marketing-email
     * compliance problem. The visitor token is signed over the delivery address and the category, and the public
     * route it names stops further email to that address (22 §4.9 item 3).
     */
    const token = await signVisitorUnsubscribeToken(rt.unsubscribeKey, { address: s.to, category });
    unsubscribeUrl = `${publicOrigin(rt)}/updates/unsubscribe?token=${encodeURIComponent(token)}`;
  }
  const wrapped = wrapEmail({
    body: { subject: s.subject, preheader: s.preheader, textBody: s.textBody, htmlBody: s.htmlBody },
    category,
    messageRef: s.ref,
    mood: s.recipientKind === 'lab_member' ? 'lab_dark' : 'paper',
    why: whyFor(category),
    preferencesUrl: s.recipientKind === 'visitor' ? `${origin}/help/contact` : `${origin}/settings/notifications`,
    unsubscribeUrl,
    isRights: s.isRights,
    replyable: s.replyToken !== null,
    contactUrl: s.recipientKind === 'lab_member' ? `${rt.origins.labs}/support` : `${origin}/help/contact`,
    appHost: new URL(origin).host,
    entityLine: 'Pantheons AI',
  });
  const headers: Record<string, string> = { 'X-Entity-Ref-ID': s.ref };
  if (unsubscribeUrl !== null) {
    headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  return { html: wrapped.html, text: wrapped.text, headers, replyTo: s.replyToken !== null ? replyAddress(s.replyToken) : undefined };
}

function isRetryable(error: unknown): boolean {
  if (error && typeof error === 'object' && 'retryable' in error) return Boolean((error as { retryable: unknown }).retryable);
  return true; // network failures and timeouts
}

function statusOf(error: unknown): number | null {
  return error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number' ? (error as { status: number }).status : null;
}

export async function runDeliverMessages(rt: CommsRuntime, correlationId: string, messageIds?: readonly string[]): Promise<Result<{ sent: number; retried: number; failed: number; deferred: number; suppressed: number }>> {
  const system = commsSystem('comms.deliver_messages', correlationId);
  const claimed = await rt.command(DeliverMessage, system, messageIds && messageIds.length > 0 ? { messageIds: [...messageIds] } : {});
  if (!claimed.ok) return claimed;
  const results = [];
  for (const s of claimed.value.sendable) {
    const mail = await composeEmail(rt, s);
    try {
      const sent = await rt.email.send({ from: rt.emailFrom, to: [s.to], subject: s.subject, html: mail.html, text: mail.text, idempotencyKey: s.messageId, headers: mail.headers, ...(mail.replyTo !== undefined ? { replyTo: mail.replyTo } : {}) });
      results.push({ messageId: s.messageId, outcome: 'accepted' as const, providerMessageId: sent.providerMessageId, httpStatus: 200, reservedAt: s.reservedAt });
    } catch (error) {
      results.push({ messageId: s.messageId, outcome: isRetryable(error) ? ('retryable' as const) : ('permanent' as const), providerMessageId: null, httpStatus: statusOf(error), reservedAt: s.reservedAt });
    }
  }
  if (results.length === 0) return { ok: true, value: { sent: 0, retried: 0, failed: 0, deferred: claimed.value.deferred, suppressed: claimed.value.suppressed } };
  const recorded = await rt.command(RecordSendResults, system, { results });
  if (!recorded.ok) return recorded;
  return { ok: true, value: { ...recorded.value, deferred: claimed.value.deferred, suppressed: claimed.value.suppressed } };
}
