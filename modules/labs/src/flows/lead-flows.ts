/**
 * M-43 lead intake and the Cal.com booking ACL (13 §4.1, §8). The bot check and IP hashing run before the
 * transaction (00 §10); the command enforces the per-email and per-IP limits. The booking webhook body is never
 * trusted alone: the booking is re-read from Cal.com and must carry the lead reference set by the booking link.
 */
import { ok, systemActor, type ActorContext, type Result } from '@pantheons/kernel';
import { AttachLeadBooking } from '../commands/attach-lead-booking';
import { SubmitLead } from '../commands/submit-lead';
import { labsFail } from '../domain/errors';
import type { LabsRuntime } from './runtime';

/** M-43 field values (the public form's own codes) → 13's lead enums. */
const ORG_TYPES: Record<string, 'frontier_lab' | 'ai_product_company' | 'enterprise_regulated' | 'research_institution' | 'other'> = {
  frontier: 'frontier_lab', product: 'ai_product_company', enterprise: 'enterprise_regulated', research: 'research_institution', other: 'other',
};
const NEEDS: Record<string, 'evaluations_rubrics' | 'preference_sft' | 'environments_verifiers' | 'pilot' | 'rubric_audit' | 'not_sure'> = {
  evaluations: 'evaluations_rubrics', 'expert-data': 'preference_sft', environments: 'environments_verifiers', pilot: 'pilot', audit: 'rubric_audit', unsure: 'not_sure',
};
// [decided in build: M-43's "not sure yet" timeline has no lead enum; it is stored as no timeline.]
const TIMELINES: Record<string, 'within_month' | 'within_quarter' | 'exploring'> = { month: 'within_month', quarter: 'within_quarter', later: 'exploring' };
const SECURITY: Record<string, 'standard' | 'client_environment' | 'air_gapped_request'> = { standard: 'standard', yours: 'client_environment', isolated: 'air_gapped_request' };

export interface LeadForm {
  readonly email: string;
  readonly name: string;
  readonly role: string | null;
  readonly orgType: string | null;
  readonly needs: readonly string[];
  readonly fields: string | null;
  readonly timeline: string | null;
  readonly security: string | null;
  readonly notes: string | null;
}

export function leadFormFrom(data: { get(name: string): unknown; getAll(name: string): unknown[] }): LeadForm {
  const s = (k: string): string | null => {
    const v = data.get(k);
    return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
  };
  return { email: s('email') ?? '', name: s('name') ?? '', role: s('role'), orgType: s('org_type'), needs: data.getAll('needs').filter((v): v is string => typeof v === 'string'), fields: s('fields'), timeline: s('timeline'), security: s('security'), notes: s('notes') };
}

export type SubmitLeadOutcome = { leadRef: string; replyBy: string | null; bookingUrl: string | null; duplicate: boolean };

export async function submitLeadForm(
  rt: LabsRuntime,
  form: LeadForm,
  meta: { readonly actor: ActorContext; readonly ip: string | null; readonly turnstileToken: string | null; readonly consentVersionId: string | null },
): Promise<Result<SubmitLeadOutcome>> {
  if (meta.consentVersionId === null) return labsFail('DEPENDENCY_UNAVAILABLE', { query: 'content.GetLegalDocument', document: 'privacy' });
  const botCheck = await rt.botCheck.verify(meta.turnstileToken, meta.ip);
  const ipSha256 = meta.ip && rt.ipHashPepper ? await rt.sha256.hex(`${rt.ipHashPepper}:${meta.ip}`) : null;
  // The free-text "fields" answer has no taxonomy ids yet; it is kept with the notes for the delivery lead.
  const notes = [form.fields ? `Fields: ${form.fields}` : null, form.notes].filter((x): x is string => x !== null).join('\n\n') || null;
  const r = await rt.command(SubmitLead, meta.actor, {
    workEmail: form.email,
    fullName: form.name,
    roleTitle: form.role,
    organisationType: ORG_TYPES[form.orgType ?? ''] ?? 'other',
    needs: [...new Set(form.needs.map((n) => NEEDS[n]).filter((n) => n !== undefined))],
    timeline: TIMELINES[form.timeline ?? ''] ?? null,
    securityNeed: SECURITY[form.security ?? ''] ?? null,
    notes: notes ? notes.slice(0, 5000) : null,
    consentVersionId: meta.consentVersionId,
    botCheck,
    ipSha256,
  });
  if (!r.ok) return r;
  return ok({ leadRef: r.value.leadRef, replyBy: r.value.replyBy, bookingUrl: rt.calendar?.bookingUrl(r.value.leadRef) ?? null, duplicate: r.value.duplicate });
}

/** Cal.com `BOOKING_CREATED` → AttachLeadBooking (unknown lead → ignored, 13 §5.4). */
export async function attachBookingFromWebhook(rt: LabsRuntime, bookingUid: string, correlationId: string): Promise<Result<{ attached: boolean }>> {
  if (!rt.calendar) return labsFail('DEPENDENCY_UNAVAILABLE', { provider: 'calcom' });
  const booking = await rt.calendar.getBooking(bookingUid);
  if (!booking.ok) return booking;
  if (!booking.value.leadRef || booking.value.status === 'cancelled' || booking.value.status === 'rejected') return ok({ attached: false });
  const r = await rt.command(AttachLeadBooking, systemActor('labs.on_calcom_booking', correlationId), { leadRef: booking.value.leadRef, bookingRef: booking.value.uid, startsAt: booking.value.startsAt });
  if (!r.ok) return r.error.code === 'LABS.LEAD_NOT_FOUND' ? ok({ attached: false }) : r;
  return ok({ attached: r.value.attached });
}
