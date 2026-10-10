/**
 * `/waitlist/unsubscribe?token=…` — one click off the M-19 panel waitlist (14 §3.4 "Unsubscribe one click";
 * RFC 8058).
 *
 * `unsubscribeWaitlist` was exported from `@pantheons/staffing` and called from nowhere, so there was no way for a
 * waitlist subscriber — a visitor with no account and no settings page — to leave the list at all.
 * `staffing.GetWaitlistContact` mints the link as `/waitlist/unsubscribe?token=…`; this is the other end of it.
 *
 *   GET   changes nothing and shows the confirm page, so a link scanner or a prefetch cannot take anyone off a
 *         list they wanted to be on.
 *   POST  does it: the mailbox provider's own one-click button posts here with no cookies and no session, and so
 *         does the confirm page's form. The signed token is the whole authority and names one subscription.
 *
 * `UnsubscribeFromWaitlist` moves the row to `unsubscribed`, erases the stored address and keeps only its keyed
 * hash, so we can be sure never to email it again. It is idempotent: a second click says the same thing.
 */
import type { ActorContext } from '@pantheons/kernel';
import { unsubscribeWaitlist } from '@pantheons/staffing';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { staffingRuntime } from '@/server/staffing-runtime';
import { quietOk, seeOther, wantsHtml } from '../../_lib/lists';

const CONFIRM = '/waitlist/unsubscribe/confirm';

function tokenOf(url: URL): string {
  return url.searchParams.get('token') ?? '';
}

export async function GET(request: Request): Promise<Response> {
  const token = tokenOf(new URL(request.url));
  return seeOther(token === '' ? `${CONFIRM}?state=invalid` : `${CONFIRM}?token=${encodeURIComponent(token)}`);
}

export async function POST(request: Request): Promise<Response> {
  let token = tokenOf(new URL(request.url));
  if (token === '') {
    // The confirm page's form posts the token in the body; a provider may do either.
    try {
      const field = (await request.formData()).get('token');
      if (typeof field === 'string') token = field;
    } catch {
      // A provider's one-click body is `List-Unsubscribe=One-Click`, so the query string carries the token.
    }
  }
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const actor: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
  const result = token === '' ? null : await unsubscribeWaitlist(staffingRuntime(), actor, token);

  if (result === null || !result.ok) {
    // An unreadable or tampered token. A provider is told nothing; a person is told the link does not work, and
    // never whose address it was.
    return wantsHtml(request) ? seeOther(`${CONFIRM}?state=invalid`) : quietOk();
  }
  return wantsHtml(request) ? seeOther(`${CONFIRM}?state=done`) : quietOk();
}
