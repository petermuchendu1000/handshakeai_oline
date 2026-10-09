/** staffing.RevokeReferralLink (v1, 14 §3.14; E-44): the referrer, or supply ops for spam. Revoked links stay revoked. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isPractitioner, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findCode, setCodeStatus } from '../infra/referrals-repo';
import { staffCan } from '../infra/scope';

export const RevokeReferralLink = defineCommand({
  name: 'staffing.RevokeReferralLink',
  input: z.object({ referralCodeId: z.uuid() }),
  output: z.object({ revoked: z.boolean() }),
  consequential: false,
  authorize: either(isPractitioner, staff('supply_ops')),
  handler: async (ctx, input) => {
    const code = await ctx.asWriter('staffing', (w) => findCode(w, input.referralCodeId));
    if (!code) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'practitioner' && code.referrerPractitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'referrals:decide'))) return fail(STAFFING_ERRORS.forbidden);
    return ctx.asWriter('staffing', async (w) => {
      const revoked = await setCodeStatus(w, code.id, ['active', 'paused'], 'revoked');
      await ctx.recordAudit({ action: 'edit', objectType: 'referral_code', objectId: code.id, details: { status: 'revoked' } });
      return ok({ revoked });
    });
  },
});
