/**
 * The M-19 waitlist flows (14 §4.3): Turnstile, the keyed email hash and the confirm token are prepared here, so the
 * commands never see a pepper; the address itself is stored only because 22 sends to it (pii:direct, erasable).
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { STAFFING_ERRORS } from '../domain/errors';
import { ConfirmWaitlistSubscription } from '../commands/confirm-waitlist-subscription';
import { SubscribeToWaitlist } from '../commands/subscribe-to-waitlist';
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
