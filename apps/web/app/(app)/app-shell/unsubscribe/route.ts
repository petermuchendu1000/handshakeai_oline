/**
 * One-click unsubscribe, `/unsubscribe` on the app host (22 §4.9 item 3; RFC 8058).
 *
 * Every non-rights email carries `List-Unsubscribe: <https://app…/unsubscribe?token=…>` together with
 * `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, so the mailbox provider's own "unsubscribe" button sends a
 * **POST to this exact URL with no cookies and no session**. RFC 8058 requires that one URL to answer both verbs,
 * which is why this is a route handler and not a page:
 *
 *   POST  the one-click action itself (provider button, and the confirm page's form). The signed token is the
 *         whole authority: it names the user, the category and the channel, and nothing else can be changed with
 *         it. Answers 200 to the provider and 303 to the confirm page for a browser.
 *   GET   a person clicked the footer link: 303 to `/unsubscribe/confirm`, which explains what will stop and asks
 *         them to confirm. A GET never changes anything, so a link scanner or prefetch cannot unsubscribe anyone.
 *
 * Rights categories cannot be unsubscribed at all: the command refuses them with
 * `COMMS.CANNOT_UNSUBSCRIBE_RIGHTS` and rights emails carry no such header in the first place (22 §4.9).
 */
import { anonymousActor } from '@pantheons/iam';
import { unsubscribeWithToken } from '@pantheons/comms';
import { commsRuntime } from '@/server/comms-runtime';
import { requestFacts } from '@/server/request';

const CONFIRM = '/unsubscribe/confirm';

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, 'cache-control': 'no-store' } });
}

/** A browser follows a redirect to the page; a mail provider wants a plain 200 and reads no HTML. */
function wantsHtml(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes('text/html');
}

export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  return seeOther(token === '' ? `${CONFIRM}?state=invalid` : `${CONFIRM}?token=${encodeURIComponent(token)}`);
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  let token = url.searchParams.get('token') ?? '';
  if (token === '') {
    // The confirm page's own form posts the token in the body; so may a provider.
    try {
      const body = await request.formData();
      const field = body.get('token');
      if (typeof field === 'string') token = field;
    } catch {
      // A provider's one-click body is `List-Unsubscribe=One-Click`, which is all the token in the query needs.
    }
  }

  const facts = await requestFacts();
  if (facts === null) return new Response('Not found', { status: 404 });
  const actor = anonymousActor(facts);

  const result = token === '' ? null : await unsubscribeWithToken(commsRuntime(), actor, token);

  if (result === null) {
    // An unreadable or tampered token. Never say whose address it was.
    return wantsHtml(request) ? seeOther(`${CONFIRM}?state=invalid`) : new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
  }
  if (!result.ok) {
    return wantsHtml(request)
      ? seeOther(`${CONFIRM}?state=refused&code=${encodeURIComponent(result.error.code)}`)
      : new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
  }
  const { category, channel } = result.value;
  return wantsHtml(request)
    ? seeOther(`${CONFIRM}?state=done&category=${encodeURIComponent(category)}&channel=${encodeURIComponent(channel)}`)
    : new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
}
