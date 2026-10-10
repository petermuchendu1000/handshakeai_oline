/**
 * `/updates/unsubscribe` — one click off a list a VISITOR is on, for the two kinds of link that can reach it
 * (22 §4.9 item 3; 23 §3.8; RFC 8058).
 *
 *   ?s=<subscription id>&t=<token>   a 23 topic subscription: `content.Unsubscribe`, which had no caller anywhere
 *                                    in `apps/`. The token is the keyed hash of the id and topic.
 *   ?token=<visitor token>           the `List-Unsubscribe` header 22 now attaches to every non-rights email to a
 *                                    visitor. It is signed with the comms unsubscribe key over the delivery
 *                                    address and the category, because comms knows the address it sent to but not
 *                                    which list row it belongs to. It stops every further waitlist email to that
 *                                    address (`unsubscribeWaitlistByEmail`).
 *
 *   GET   changes nothing and shows the confirm page, so a link scanner or prefetch cannot unsubscribe anyone.
 *   POST  does it, with no cookies and no session: the provider's own one-click button and the confirm page's
 *         form post to this same URL, which is what RFC 8058 requires.
 *
 * A provider's request is answered 200 with no body whatever happened, so a one-click button never shows a reason
 * and never leaks whether an address was on a list.
 */
import { verifyVisitorUnsubscribeToken } from '@pantheons/comms';
import { Unsubscribe as ContentUnsubscribe } from '@pantheons/content';
import { systemActor, type ActorContext } from '@pantheons/kernel';
import { unsubscribeWaitlistByEmail } from '@pantheons/staffing';
import { commsRuntime } from '@/server/comms-runtime';
import { runCommand } from '@/server/composition';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { staffingRuntime } from '@/server/staffing-runtime';
import { quietOk, seeOther, wantsHtml } from '../../_lib/lists';

const CONFIRM = '/updates/unsubscribe/confirm';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Link {
  readonly subscriptionId: string | null;
  readonly contentToken: string | null;
  readonly visitorToken: string | null;
}

/** Reads a link out of the query string and, for the form post, the body; nothing else is trusted. */
async function linkOf(request: Request): Promise<Link> {
  const q = new URL(request.url).searchParams;
  let s = q.get('s');
  let tk = q.get('t');
  let visitor = q.get('token');
  if (s === null && tk === null && visitor === null && request.method === 'POST') {
    try {
      const body = await request.formData();
      const str = (name: string) => {
        const v = body.get(name);
        return typeof v === 'string' && v.length > 0 ? v : null;
      };
      s = str('s');
      tk = str('t');
      visitor = str('token');
    } catch {
      // A provider's one-click body is `List-Unsubscribe=One-Click`; the query string carries the token.
    }
  }
  return {
    subscriptionId: s !== null && UUID.test(s) ? s : null,
    contentToken: tk,
    visitorToken: visitor,
  };
}

function query(link: Link): string {
  if (link.subscriptionId !== null && link.contentToken !== null) {
    return `s=${encodeURIComponent(link.subscriptionId)}&t=${encodeURIComponent(link.contentToken)}`;
  }
  return link.visitorToken !== null ? `token=${encodeURIComponent(link.visitorToken)}` : '';
}

export async function GET(request: Request): Promise<Response> {
  const q = query(await linkOf(request));
  return seeOther(q === '' ? `${CONFIRM}?state=invalid` : `${CONFIRM}?${q}`);
}

export async function POST(request: Request): Promise<Response> {
  const link = await linkOf(request);
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  let done = false;

  if (link.subscriptionId !== null && link.contentToken !== null) {
    const actor: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
    const r = await runCommand(ContentUnsubscribe, actor, { subscriptionId: link.subscriptionId, token: link.contentToken });
    done = r.ok;
  } else if (link.visitorToken !== null) {
    const claim = await verifyVisitorUnsubscribeToken(commsRuntime().unsubscribeKey, link.visitorToken);
    if (claim !== null) {
      // The signature is the authority; the address is then hashed inside the staffing flow and the command runs
      // as the job that acts on the person's own one-click request, never as the person.
      const r = await unsubscribeWaitlistByEmail(staffingRuntime(), systemActor('staffing.waitlist_unsubscribe', correlationId), claim.address);
      done = r.ok;
    }
  }

  if (!wantsHtml(request)) return quietOk();
  return seeOther(done ? `${CONFIRM}?state=done` : `${CONFIRM}?state=invalid`);
}
