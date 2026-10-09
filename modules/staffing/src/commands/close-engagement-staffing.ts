/**
 * staffing.CloseEngagementStaffing (14 §5.4 `onEngagementClosed`): withdraw sent offers and unsigned accepted offers
 * (`engagement_closed`), lapse open candidates, pause referral codes into it. Live placements are not ended: every
 * ending needs notice or wind-down (C2), so A-10 shows an ending review prompt instead.
 */
import { defineCommand, executeCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { lapseEngagementCandidates } from '../infra/matching-repo';
import { offersOfEngagement } from '../infra/offers-repo';
import { envOf } from './_env';
import { SetReferralTargetStatus } from './set-referral-targets';
import { WithdrawOffer } from './withdraw-offer';

export const CloseEngagementStaffing = defineCommand({
  name: 'staffing.CloseEngagementStaffing',
  input: z.object({ engagementId: z.uuid() }),
  output: z.object({ withdrawn: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    let withdrawn = 0;
    for (const o of (await offersOfEngagement(ctx.tx, input.engagementId)).filter((x) => ['draft', 'sent', 'accepted'].includes(x.status))) {
      const r = await executeCommand(WithdrawOffer, envOf(ctx), { offerId: o.id, reasonCode: 'engagement_closed' });
      if (!r.ok) return r;
      withdrawn += 1;
    }
    await ctx.asWriter('staffing', (w) => lapseEngagementCandidates(w, input.engagementId));
    const paused = await executeCommand(SetReferralTargetStatus, envOf(ctx), { engagementId: input.engagementId, hasWork: false });
    if (!paused.ok) return paused;
    return ok({ withdrawn });
  },
});
