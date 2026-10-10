/**
 * staffing.SubscribeToWaitlist (14 §3.4, §4.3; M-19, M-03, M-04, M-05, M-13). Anonymous. The flow has already
 * verified the Turnstile token, hashed the email with the keyed pepper and derived the confirm token from the new
 * subscription id; this command applies the rate limit, the consent rule and the double opt-in states. Minimum
 * data only; a free-text field becomes a demand signal for supply ops and no panel.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingWaitlistDemandSignal, StaffingWaitlistSubscribed } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isAnonymous, isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { subscribeOutcome } from '../domain/referrals';
import { readNumbers, sha256Text, sql } from '../infra/db';
import { findListedPanelBySlug } from '../infra/panels-repo';
import { countryCodeFor, findSubscription, insertSubscription, renewPending } from '../infra/waitlist-repo';

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);

export const SubscribeToWaitlist = defineCommand({
  name: 'staffing.SubscribeToWaitlist',
  input: z
    .object({
      subscriptionId: z.uuid(),
      panelSlug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120).nullable(),
      fieldFreeText: z.string().trim().min(1).max(200).nullable(),
      email: z.email().max(320),
      emailHmac: hex64,
      subFieldIds: z.array(z.uuid()).max(20).default([]),
      country: z.string().trim().min(2).max(80),
      hoursBand: z.enum(['lt_10', '10_20', 'gt_20']).nullable().default(null),
      consentOpeningAlerts: z.literal(true),
      consentUpdates: z.boolean().default(false),
      consentTextVersion: z.string().min(1).max(64),
      sourcePageId: z.enum(['M-19', 'M-03', 'M-04', 'M-05', 'M-13']),
      confirmTokenSha256: hex64,
      botCheck: z.enum(['passed', 'failed', 'unavailable']),
      /** Keyed hash of the requester's IP: the rate-limit subject (never the IP). */
      subjectHmac: hex64,
    })
    .refine((v) => v.panelSlug !== null || v.fieldFreeText !== null, { path: ['panelSlug'] }),
  output: z.object({ subscriptionId: z.uuid(), outcome: z.enum(['pending_confirmation', 'renewed']) }),
  consequential: false,
  errors: [STAFFING_ERRORS.alreadySubscribed.code, STAFFING_ERRORS.rateLimited.code, STAFFING_ERRORS.botCheckFailed.code, STAFFING_ERRORS.validation.code],
  authorize: either(isAnonymous, isPractitioner),
  handler: async (ctx, input) => {
    // Fail closed with "try again" (14 §8 Turnstile): never a silent accept.
    if (input.botCheck !== 'passed') return fail(STAFFING_ERRORS.botCheckFailed);
    const limits = await readNumbers(ctx, ['staffing.waitlist_subscribe_limit', 'staffing.waitlist_subscribe_window_seconds', 'staffing.waitlist_unconfirmed_ttl_hours']);
    if (!limits.ok) return limits;
    const limited = await sql(ctx.tx)<{ allowed: boolean; retry_at: Date | null }[]>`
      select allowed, retry_at from platform.check_rate_limit('staffing.waitlist_subscribe', ${`ip:${input.subjectHmac}`},
        ${limits.value['staffing.waitlist_subscribe_limit']}, ${limits.value['staffing.waitlist_subscribe_window_seconds']})`;
    if (limited[0]?.allowed !== true) return fail({ ...STAFFING_ERRORS.rateLimited, details: { retryAt: limited[0]?.retry_at?.toISOString() ?? null } });
    const countryCode = await countryCodeFor(ctx.tx, input.country);
    if (countryCode === null) return fail({ ...STAFFING_ERRORS.validation, details: { field: 'country' } });
    const panel = input.panelSlug !== null ? await findListedPanelBySlug(ctx.tx, input.panelSlug) : null;
    if (input.panelSlug !== null && (!panel || !panel.isListed)) return fail({ ...STAFFING_ERRORS.validation, details: { field: 'panelSlug' } });
    const expiresAt = new Date(Date.parse(ctx.now) + limits.value['staffing.waitlist_unconfirmed_ttl_hours'] * 3_600_000).toISOString();
    return ctx.asWriter('staffing', async (w) => {
      const existing = await findSubscription(w, panel?.id ?? null, input.emailHmac);
      const outcome = subscribeOutcome(existing?.status ?? null);
      if (outcome === 'already') return fail(STAFFING_ERRORS.alreadySubscribed);
      if (outcome === 'renew_pending' && existing) {
        await renewPending(w, existing.id, expiresAt);
        const e = await ctx.emit(StaffingWaitlistSubscribed, { subscription_id: formatTypedId('wls', existing.id), panel_id: formatTypedId('pnl', existing.panelId ?? existing.id) }, { aggregateId: existing.id });
        return e.ok ? ok({ subscriptionId: existing.id, outcome: 'renewed' as const }) : e;
      }
      await insertSubscription(w, {
        id: input.subscriptionId, panelId: panel?.id ?? null, fieldFreeText: panel ? null : input.fieldFreeText, subFieldIds: input.subFieldIds,
        email: input.email, emailHmac: input.emailHmac, countryCode, weeklyHoursBand: input.hoursBand, consentUpdates: input.consentUpdates,
        consentTextVersion: input.consentTextVersion, tokenSha256: input.confirmTokenSha256, expiresAt, sourcePageId: input.sourcePageId,
      });
      if (panel) {
        const e = await ctx.emit(StaffingWaitlistSubscribed, { subscription_id: formatTypedId('wls', input.subscriptionId), panel_id: formatTypedId('pnl', panel.id) }, { aggregateId: input.subscriptionId });
        if (!e.ok) return e;
      } else {
        const textSha = await sha256Text(w, (input.fieldFreeText as string).toLowerCase());
        const e = await ctx.emit(StaffingWaitlistDemandSignal, { subscription_id: formatTypedId('wls', input.subscriptionId), field_free_text_sha256: textSha }, { aggregateId: input.subscriptionId });
        if (!e.ok) return e;
      }
      return ok({ subscriptionId: input.subscriptionId, outcome: 'pending_confirmation' as const });
    });
  },
});
