/**
 * The M-19 waitlist flows (14 §4.3): Turnstile, the keyed email hash and the confirm token are prepared here, so the
 * commands never see a pepper; the address itself is stored only because 22 sends to it (pii:direct, erasable).
 *
 * Who calls what:
 *   subscribeToWaitlist         `/forms/waitlist` (M-19 and the other pages that carry the form)
 *   confirmWaitlist             `/waitlist/confirm?token=…` — the double opt-in link in the confirmation email
 *   unsubscribeWaitlist         `/waitlist/unsubscribe?token=…` — the one-click link in every waitlist email
 *   unsubscribeWaitlistByEmail  `/updates/unsubscribe?token=…` — 22's RFC 8058 header for visitor mail, which
 *                               knows the address it sent to but not which subscription it belongs to
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { STAFFING_ERRORS } from '../domain/errors';
import { ConfirmWaitlistSubscription } from '../commands/confirm-waitlist-subscription';
import { SubscribeToWaitlist } from '../commands/subscribe-to-waitlist';
import { SuppressWaitlistSubscription } from '../commands/suppress-waitlist-subscription';
import { UnsubscribeFromWaitlist } from '../commands/unsubscribe-from-waitlist';
import { sha256Hex } from '../infra/keyed-hash';
import type { StaffingRuntime } from './runtime';

export interface WaitlistForm {
  panelSlug: string | null;
  fieldFreeText: string | null;
  email: string;
  country: string;
  hoursBand: 'lt_10' | '10_20' | 'gt_20' | null;
  consentOpeningAlerts: boolean;
  consentUpdates: boolean;
  consentTextVersion: string;
  sourcePageId: 'M-19' | 'M-03' | 'M-04' | 'M-05' | 'M-13';
  botToken: string | null;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function subscribeToWaitlist(rt: StaffingRuntime, actor: ActorContext, req: { ip: string | null }, form: WaitlistForm): Promise<Result<{ subscriptionId: string; outcome: 'pending_confirmation' | 'renewed' }>> {
  if (!form.consentOpeningAlerts) return fail({ ...STAFFING_ERRORS.validation, details: { field: 'consent' } });
  const email = normaliseEmail(form.email);
  const subscriptionId = crypto.randomUUID();
  const [emailHmac, subjectHmac, token, botCheck] = await Promise.all([
    rt.hasher.hash('email', email),
    rt.hasher.hash('ip', req.ip ?? 'unknown'),
    rt.tokens.confirmToken(subscriptionId),
    rt.botCheck.verify(form.botToken, req.ip),
  ]);
  return rt.command(SubscribeToWaitlist, actor, {
    subscriptionId, panelSlug: form.panelSlug, fieldFreeText: form.fieldFreeText, email, emailHmac, subFieldIds: [], country: form.country, hoursBand: form.hoursBand,
    consentOpeningAlerts: true, consentUpdates: form.consentUpdates, consentTextVersion: form.consentTextVersion, sourcePageId: form.sourcePageId,
    confirmTokenSha256: await sha256Hex(token), botCheck, subjectHmac,
  });
}

export async function confirmWaitlist(rt: StaffingRuntime, actor: ActorContext, token: string): Promise<Result<{ subscriptionId: string; panelId: string | null; alreadyConfirmed: boolean }>> {
  const id = await rt.tokens.verify(token, 'confirm');
  if (id === null) return fail(STAFFING_ERRORS.tokenInvalid);
  return rt.command(ConfirmWaitlistSubscription, actor, { subscriptionId: id, tokenSha256: await sha256Hex(token) });
}

export async function unsubscribeWaitlist(rt: StaffingRuntime, actor: ActorContext, token: string): Promise<Result<{ unsubscribed: boolean }>> {
  const id = await rt.tokens.verify(token, 'unsubscribe');
  if (id === null) return fail(STAFFING_ERRORS.tokenInvalid);
  const r = await rt.command(UnsubscribeFromWaitlist, actor, { subscriptionId: id });
  return r.ok ? ok(r.value) : r;
}

/**
 * One-click unsubscribe where the caller knows the ADDRESS but not the subscription (22's visitor
 * `List-Unsubscribe` header, RFC 8058). The address is hashed with the staffing pepper here, so the command still
 * never sees it, and every confirmed subscription on that hash stops receiving mail.
 *
 * This stops the sending, which is what one-click unsubscribe must do, and it is the strongest action available
 * from an address alone: `UnsubscribeFromWaitlist` moves the row to `unsubscribed` and erases the address, but it
 * needs the subscription's own token. The emailed footer link and CTA use that token route. This stays the
 * header's fallback for a request that arrives with only an address; `staffing.GetWaitlistContact` now returns
 * `unsubscribe_token` in 22's facts shape, so a header built from the facts can take the erasing route instead.
 */
export async function unsubscribeWaitlistByEmail(rt: StaffingRuntime, actor: ActorContext, email: string): Promise<Result<{ stopped: number }>> {
  const emailHmac = await rt.hasher.hash('email', normaliseEmail(email));
  const r = await rt.command(SuppressWaitlistSubscription, actor, { emailHmac });
  return r.ok ? ok({ stopped: r.value.suppressed }) : r;
}
