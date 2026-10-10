/**
 * Form endpoint for public forms. For most forms the service does not run yet: the endpoint reads only the `return`
 * path, discards every other field without logging or storing it (no personal data is kept, `30` §7), and answers
 * 303 to the originating page with `?status=not-open#form`. The return path is validated so the endpoint cannot be
 * used as an open redirect.
 *
 * The `waitlist` form (M-19) IS live: it is handed to staffing's `subscribeToWaitlist` flow (14 §4.3), which keyed-
 * hashes the address, runs the Turnstile check and stores a pending-confirmation subscription.
 *
 * The status this endpoint hands back names what the flow did, so M-19 can say it truthfully, with one deliberate
 * exception: ALREADY_SUBSCRIBED reads as success, because the page must not become a way of testing whether an
 * address is on the list. Nothing is stored on any refusal, and each refusal keeps its own status so the page never
 * has to guess at the reason.
 */
import type { ActorContext } from '@pantheons/kernel';
import { subscribeToWaitlist, type WaitlistForm } from '@pantheons/staffing';
import { isFormName, notOpenLocation } from '../../_lib/forms';
import { staffingRuntime } from '@/server/staffing-runtime';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';

const SAFE_PATH = /^\/[a-z0-9\-/]{0,120}$/;
/** The version of the M-19 wording a subscriber ticked the consent boxes against; bumped whenever that copy changes. */
const CONSENT_TEXT_VERSION = 'm19-notify-v2';

/**
 * How a refusal from `subscribeToWaitlist` reads on M-19. ALREADY_SUBSCRIBED is answered like a success on purpose
 * (see the file comment); everything else names itself, because nothing is stored in any of these cases and saying
 * which rule stopped it leaks nothing about who is on the list.
 */
const WAITLIST_REFUSAL: Readonly<Record<string, string>> = {
  'STAFFING.ALREADY_SUBSCRIBED': 'waitlisted',
  'STAFFING.RATE_LIMITED': 'too-many',
  'STAFFING.BOT_CHECK_FAILED': 'check-failed',
};

/** VALIDATION carries the field that failed: only the consent one is the visitor's to fix by ticking a box. */
function waitlistStatus(result: Awaited<ReturnType<typeof subscribeToWaitlist>>): string {
  if (result.ok) return 'waitlisted';
  if (result.error.code === 'STAFFING.VALIDATION') {
    return result.error.details?.['field'] === 'consent' ? 'needs-consent' : 'needs-detail';
  }
  return WAITLIST_REFUSAL[result.error.code] ?? 'error';
}

/** Redirect target back to the originating page with a status, reusing the open-redirect guard. */
function statusLocation(returnPath: unknown, status: string): string {
  const path = typeof returnPath === 'string' && SAFE_PATH.test(returnPath) && !returnPath.includes('//') ? returnPath : '/';
  return `${path}?status=${status}#form`;
}

/** The panel slug of a `/panels/<slug>/notify` return path, or null (homepage, briefs board, …). */
function panelSlugOf(returnPath: unknown): string | null {
  if (typeof returnPath !== 'string') return null;
  const m = /^\/panels\/([a-z0-9]+(?:-[a-z0-9]+)*)\/notify$/.exec(returnPath);
  return m ? (m[1] ?? null) : null;
}

const HOURS_BAND: Readonly<Record<string, WaitlistForm['hoursBand']>> = { low: 'lt_10', mid: '10_20', high: 'gt_20' };

export async function POST(request: Request, { params }: { params: Promise<{ form: string }> }): Promise<Response> {
  const { form } = await params;
  if (!isFormName(form)) return new Response('Not found', { status: 404 });

  let body: FormData | null = null;
  try {
    body = await request.formData();
  } catch {
    // A malformed body still gets the neutral answer.
  }
  const returnPath = body?.get('return') ?? '/';

  if (form === 'waitlist' && body) {
    const email = String(body.get('email') ?? '').trim();
    const panelSlug = panelSlugOf(returnPath);
    const fieldText = String(body.get('field') ?? '').trim();
    const country = String(body.get('country') ?? '').trim();
    const hours = String(body.get('hours') ?? '').trim();
    const waitlistForm: WaitlistForm = {
      panelSlug,
      fieldFreeText: panelSlug ? null : fieldText || null,
      email,
      country,
      hoursBand: HOURS_BAND[hours] ?? null,
      consentOpeningAlerts: body.get('consent_briefs') === 'yes',
      consentUpdates: body.get('consent_updates') === 'yes',
      consentTextVersion: CONSENT_TEXT_VERSION,
      sourcePageId: 'M-19',
      botToken: (body.get('cf-turnstile-response') as string | null) ?? null,
    };
    const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
    const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    const actor: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
    const result = await subscribeToWaitlist(staffingRuntime(), actor, { ip }, waitlistForm);
    const status = waitlistStatus(result);
    return new Response(null, { status: 303, headers: { location: statusLocation(returnPath, status), 'cache-control': 'no-store', [CORRELATION_HEADER]: correlationId } });
  }

  return new Response(null, { status: 303, headers: { location: notOpenLocation(returnPath), 'cache-control': 'no-store' } });
}
