/**
 * staffing.ApplyEngagementRateRaise (14 §4.9, §5.4 `onEngagementRateRaised`; C3, 35 R-052): every live placement on
 * the engagement below the new rate is raised (system, DR each), and sent offers are revised upward. Never down.
 */
import { defineCommand, executeCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { offersOfEngagement } from '../infra/offers-repo';
import { placementsWhere } from '../infra/placements-repo';
import { envOf } from './_env';
import { RaisePlacementRate } from './raise-placement-rate';
import { ReviseOffer } from './revise-offer';

export const ApplyEngagementRateRaise = defineCommand({
  name: 'staffing.ApplyEngagementRateRaise',
  input: z.object({ engagementId: z.uuid(), newRateMinor: z.string().regex(/^[1-9][0-9]{0,17}$/), currency: z.string().regex(/^[A-Z]{3}$/), rateUnit: z.string(), effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), applyToActivePlacements: z.boolean().default(true) }),
  output: z.object({ raised: z.number().int(), revised: z.number().int(), failed: z.number().int() }),
  consequential: false,
  commitments: ['C3'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    let raised = 0;
    let revised = 0;
    let failed = 0;
    if (input.applyToActivePlacements) {
      for (const p of await placementsWhere(ctx.tx, { engagementId: input.engagementId, statuses: ['onboarding', 'active', 'ending'] })) {
        if (p.currency !== input.currency || p.rateUnit !== input.rateUnit || BigInt(p.lockedRateMinor) >= BigInt(input.newRateMinor)) continue;
        const r = await executeCommand(RaisePlacementRate, envOf(ctx), { placementId: p.id, newRateMinor: input.newRateMinor, effectiveOn: input.effectiveOn, reasoning: 'The engagement rate was raised; every live placement below it moves up (Rate Lock).' });
        if (r.ok) raised += 1;
        else failed += 1;
      }
    }
    for (const o of (await offersOfEngagement(ctx.tx, input.engagementId)).filter((x) => x.status === 'sent')) {
      const r = await executeCommand(ReviseOffer, envOf(ctx), { offerId: o.id, expectedRevisionNo: o.currentRevisionNo, termChanges: { rateAmountMinor: input.newRateMinor }, reasoning: 'The engagement rate was raised before you answered.' });
      if (r.ok) revised += 1;
      else failed += 1;
    }
    return ok({ raised, revised, failed });
  },
});
