/**
 * staffing.SendReferralInvite (v1, 14 §3.15; E-44). The referrer types one address (no contact import); the
 * monthly cap is enforced; 22 sends under the referrer's name. The flow hashes the address with the keyed pepper.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { underMonthlyCap } from '../domain/referrals';
import { findCode, findInvited, insertReferral, usesThisMonth } from '../infra/referrals-repo';

export const SendReferralInvite = defineCommand({
  name: 'staffing.SendReferralInvite',
  input: z.object({ referralCodeId: z.uuid(), inviteeEmail: z.email().max(320), inviteeEmailHmac: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ referralId: z.uuid() }),
  consequential: false,
  errors: [STAFFING_ERRORS.rateLimited.code, STAFFING_ERRORS.referralTargetHasNoWork.code],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('staffing', async (w) => {
      const code = await findCode(w, input.referralCodeId);
      if (!code || code.referrerPractitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
      if (code.status !== 'active') return fail(STAFFING_ERRORS.referralTargetHasNoWork);
      const existing = await findInvited(w, code.id, input.inviteeEmailHmac);
      if (existing) return ok({ referralId: existing });
      if (!underMonthlyCap(await usesThisMonth(w, code.id, ctx.now), code.monthlyUseCap)) return fail(STAFFING_ERRORS.rateLimited);
      const id = await insertReferral(w, { codeId: code.id, inviteeEmail: input.inviteeEmail, inviteeEmailHmac: input.inviteeEmailHmac });
      await ctx.recordAudit({ action: 'create', objectType: 'referral', objectId: id, details: { channel: 'email' } });
      return ok({ referralId: id });
    }),
});
