/** staffing.ExpireReferralAttributions, job `staffing.expire_referral_attributions` (v1, daily): invites past the window expire and their email is erased. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { readNumber } from '../infra/db';
import { moveReferral, referralsWhere } from '../infra/referrals-repo';

export const ExpireReferralAttributions = defineCommand({
  name: 'staffing.ExpireReferralAttributions',
  input: z.object({}),
  output: z.object({ expired: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const days = await readNumber(ctx, 'staffing.referral_attribution_days');
    if (!days.ok) return days;
    const cutoff = Date.parse(ctx.now) - days.value * 86_400_000;
    return ctx.asWriter('staffing', async (w) => {
      let expired = 0;
      for (const r of await referralsWhere(w, { statuses: ['invited'] })) if (Date.parse(r.createdAt) < cutoff && (await moveReferral(w, r.id, ['invited'], 'expired'))) expired += 1;
      return ok({ expired });
    });
  },
});
