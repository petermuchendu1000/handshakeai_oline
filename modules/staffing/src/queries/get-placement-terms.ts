/**
 * staffing.GetPlacementTerms (14 §5.2; 15, 16, 17 in-process; E-23, W-01, E-29). The locked terms as of an instant:
 * the rate is the highest locked rate effective by then (rates only rise, so 17 prices at the higher of snapshot and
 * lock, R-046).
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPlacementTerms } from '@pantheons/contracts/staffing';
import { either, isPractitioner, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findPlacement, rateChangesOf } from '../infra/placements-repo';

export const getPlacementTerms = defineQuery(GetPlacementTerms, {
  authorize: either(isSystemActor, isPractitioner, staff('delivery_lead', 'supply_ops', 'finance_preparer', 'finance_approver', 'qa_lead')),
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    const changes = await rateChangesOf(ctx.tx, p.id);
    const at = (input.at ?? ctx.now).slice(0, 10);
    // The locked rate effective on `at`: the latest raise effective on or before it, else the rate it was locked at.
    const raises = changes.filter((c) => c.changeKind === 'rate_raise');
    const effective = raises.filter((c) => c.effectiveOn <= at).at(-1);
    const original = raises[0]?.oldRateMinor ?? p.lockedRateMinor;
    const rate = effective?.newRateMinor ?? (raises.length > 0 ? original : p.lockedRateMinor);
    return ok({
      placementId: p.id, practitionerId: p.practitionerId, engagementId: p.engagementId, status: p.status, lockedRate: { amountMinor: rate as string, currency: p.currency },
      rateUnit: p.rateUnit as 'hour', rateCardId: p.rateCardId, rateMethodVersionId: p.rateMethodVersionId, expectedWeeklySeconds: p.expectedWeeklySeconds, maxWeeklySeconds: p.maxWeeklySeconds,
      noticeDays: p.noticeDays, startOn: p.startOn, plannedEndOn: p.plannedEndOn, timeZone: p.timeZone, readyAt: p.readyAt,
      rateHistory: changes.map((c) => ({ kind: c.changeKind, oldRateMinor: c.oldRateMinor, newRateMinor: c.newRateMinor, effectiveOn: c.effectiveOn })),
    });
  },
});
