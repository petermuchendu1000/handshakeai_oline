/**
 * `labs.SubmitLead` (13 §5.1.1, §3.2, §4.1): M-43. The flow verifies Turnstile and hashes the IP before this
 * transaction; here: per-email and per-IP limits, dedupe on the open lead, insert, `SLA-LEAD-REPLY`, event.
 */
import { LabsLeadSubmitted } from '@pantheons/contracts/labs';
import { defineCommand, ok, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { LEAD_NEEDS, LEAD_SECURITY_NEEDS, LEAD_TIMELINES, ORGANISATION_TYPES } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { normaliseWorkEmail, organisationNameFromDomain } from '../domain/leads';
import { previewDueAt, startClock } from '../infra/clocks';
import { countLeadsFromEmailSince, findOpenLeadByEmail, insertLead, setLeadClock } from '../infra/orgs-repo';
import { checkRateLimit } from '../infra/platform';
import { numberParam, tid } from './_shared';

export const SubmitLead = defineCommand({
  name: 'labs.SubmitLead',
  input: z.object({
    workEmail: z.string().trim().min(3).max(320),
    fullName: z.string().trim().min(1).max(200),
    roleTitle: z.string().trim().max(200).nullable().default(null),
    organisationName: z.string().trim().max(200).nullable().default(null),
    organisationType: z.enum(ORGANISATION_TYPES),
    needs: z.array(z.enum(LEAD_NEEDS)).max(LEAD_NEEDS.length).default([]),
    fieldIds: z.array(z.uuid()).max(50).default([]),
    timeline: z.enum(LEAD_TIMELINES).nullable().default(null),
    securityNeed: z.enum(LEAD_SECURITY_NEEDS).nullable().default(null),
    notes: z.string().trim().max(5000).nullable().default(null),
    consentVersionId: z.uuid(),
    prefill: z.record(z.string(), z.string().max(60)).default({}),
    /** Turnstile outcome from the flow (13 §8: an outage accepts with a stricter limit and flags the lead). */
    botCheck: z.enum(['passed', 'failed', 'unavailable']),
    /** Keyed hash of the client IP (never the address). */
    ipSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null),
  }),
  output: z.object({ leadId: z.uuid(), leadRef: z.string(), duplicate: z.boolean(), replyBy: z.string().nullable() }),
  consequential: false,
  errors: labsCodes('BOT_CHECK_FAILED', 'LEAD_RATE_LIMITED'),
  authorize: (actor) => actor.kind === 'anonymous' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    if (input.botCheck === 'failed') return labsFail('BOT_CHECK_FAILED');
    const normal = normaliseWorkEmail(input.workEmail);
    if (normal === null) return labsFail('BOT_CHECK_FAILED', { field: 'workEmail' });
    const perEmail = await numberParam(ctx, 'labs.lead_submissions_per_email_per_day');
    if (!perEmail.ok) return perEmail;
    const perIp = await numberParam(ctx, 'labs.lead_submissions_per_ip_per_hour');
    if (!perIp.ok) return perIp;
    const replyDays = await numberParam(ctx, 'labs.lead_response_business_days');
    if (!replyDays.ok) return replyDays;

    if (input.ipSha256 !== null) {
      // Stricter limit while bot checks are unavailable (13 §8 Turnstile row).
      const limit = input.botCheck === 'unavailable' ? Math.max(1, Math.floor(perIp.value.value / 2)) : perIp.value.value;
      // Typed policy and subject (`infra/platform.ts`): the call used to pass `'labs.submit_lead.ip'` and a bare
      // hash, which 26's own check constraints refuse, so every genuine submission died as an internal error
      // rather than being counted. The limit and window are still 13's own parameter and an hour (13 §4.1).
      const limited = await checkRateLimit(ctx.tx, 'labs.submit_lead_ip', { kind: 'ip', hash: input.ipSha256 }, limit, 3600);
      if (!limited.allowed) return labsFail('LEAD_RATE_LIMITED', limited.retryAt ? { retryAt: limited.retryAt } : undefined);
    }

    const written = await ctx.asWriter('labs', async (w) => {
      const since = new Date(Date.parse(ctx.now) - 86_400_000).toISOString() as Instant;
      if ((await countLeadsFromEmailSince(w, normal.email, since)) >= perEmail.value.value) return labsFail('LEAD_RATE_LIMITED');
      const open = await findOpenLeadByEmail(w, normal.email);
      const lead = await insertLead(w, {
        workEmail: normal.email,
        emailDomain: normal.domain,
        fullName: input.fullName,
        roleTitle: input.roleTitle,
        organisationName: input.organisationName ?? organisationNameFromDomain(normal.domain),
        organisationType: input.organisationType,
        needs: input.needs,
        fieldIds: input.fieldIds,
        timeline: input.timeline,
        securityNeed: input.securityNeed,
        notes: input.notes,
        prefill: { ...input.prefill, ...(input.botCheck === 'unavailable' ? { bot_check: 'unavailable' } : {}) },
        consentVersionId: input.consentVersionId,
        status: open ? 'duplicate' : 'new',
        duplicateOfLeadId: open?.id ?? null,
        submittedAt: ctx.now,
      });
      // "We already have your request from …" (M-43): the open lead's ref, no second clock.
      if (open) return ok({ leadId: open.id, leadRef: open.ref, duplicate: true, from: open.submittedAt });
      const clock = await startClock(w, {
        clockCode: 'SLA-LEAD-REPLY', subjectType: 'lead', subjectId: lead.id, targetValue: replyDays.value.value, parameterVersionRef: replyDays.value.versionRef,
        labOrgId: null, actorKind: ctx.actor.kind, actorId: ctx.actor.userId, correlationId: ctx.actor.correlationId,
      });
      if (!clock.ok) return clock;
      await setLeadClock(w, lead.id, clock.value.clockId);
      const emitted = await ctx.emit(LabsLeadSubmitted, { lead_id: tid('lea', lead.id), organisation_type: input.organisationType, needs: input.needs, sla_clock_id: clock.value.clockId }, { aggregateId: lead.id, tenantId: null });
      if (!emitted.ok) return emitted;
      return ok({ leadId: lead.id, leadRef: lead.ref, duplicate: false, from: ctx.now });
    });
    if (!written.ok) return written;
    // The reply-by date shown on M-43 is the clock's target from the submission (P5: a date, not a countdown).
    const due = await previewDueAt(ctx.tx, 'SLA-LEAD-REPLY', written.value.from, replyDays.value.value);
    return ok({ leadId: written.value.leadId, leadRef: written.value.leadRef, duplicate: written.value.duplicate, replyBy: due.ok ? due.value : null });
  },
});
