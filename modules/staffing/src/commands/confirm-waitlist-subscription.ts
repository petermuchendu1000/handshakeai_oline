/** staffing.ConfirmWaitlistSubscription (14 §3.4; M-19 double opt-in). The flow checks the token's keyed MAC first. */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingWaitlistConfirmed } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isAnonymous, isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { confirmSubscription, findSubscriptionById } from '../infra/waitlist-repo';

export const ConfirmWaitlistSubscription = defineCommand({
  name: 'staffing.ConfirmWaitlistSubscription',
  input: z.object({ subscriptionId: z.uuid(), tokenSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ subscriptionId: z.uuid(), panelId: z.uuid().nullable(), alreadyConfirmed: z.boolean() }),
  consequential: false,
  errors: [STAFFING_ERRORS.tokenInvalid.code],
  authorize: either(isAnonymous, isPractitioner),
  handler: async (ctx, input) =>
    ctx.asWriter('staffing', async (w) => {
      const s = await findSubscriptionById(w, input.subscriptionId);
      if (!s) return fail(STAFFING_ERRORS.tokenInvalid);
      if (s.status === 'confirmed') return ok({ subscriptionId: s.id, panelId: s.panelId, alreadyConfirmed: true });
      if (s.status !== 'pending_confirmation' || s.confirmTokenSha256 !== input.tokenSha256 || s.confirmExpiresAt === null || s.confirmExpiresAt <= ctx.now) {
        return fail(STAFFING_ERRORS.tokenInvalid);
      }
      if (!(await confirmSubscription(w, s.id, ctx.now))) return fail(STAFFING_ERRORS.tokenInvalid);
      if (s.panelId !== null) {
        const e = await ctx.emit(StaffingWaitlistConfirmed, { subscription_id: formatTypedId('wls', s.id), panel_id: formatTypedId('pnl', s.panelId), country_code: s.countryCode }, { aggregateId: s.id });
        if (!e.ok) return e;
      }
      return ok({ subscriptionId: s.id, panelId: s.panelId, alreadyConfirmed: false });
    }),
});
