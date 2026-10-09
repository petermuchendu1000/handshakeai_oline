/** staffing.GetPlacementSummary (14 §5.2; 19 in-process): facts for Record finalisation; system only, pseudonymous. */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPlacementSummary } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { noticesWhere } from '../infra/endings-repo';
import { findPlacement } from '../infra/placements-repo';

export const getPlacementSummary = defineQuery(GetPlacementSummary, {
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    const notice = (await noticesWhere(ctx.tx, { placementId: p.id, statuses: ['effective', 'issued'] })).at(-1);
    return ok({ placementId: p.id, practitionerId: p.practitionerId, engagementId: p.engagementId, fieldId: p.fieldId, startOn: p.startOn, endedOn: p.endedOn, endKind: p.endKind, endingReasonCategory: notice?.reasonCode ?? null });
  },
});
