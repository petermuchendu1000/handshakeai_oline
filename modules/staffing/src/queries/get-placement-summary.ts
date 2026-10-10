/** staffing.GetPlacementSummary (14 §5.2; 19 in-process): facts for Record finalisation; system only, pseudonymous. */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPlacementSummary, type PlacementRole } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { noticesWhere, type NoticeRow } from '../infra/endings-repo';
import { findFeatures } from '../infra/features-repo';
import { findPlacement } from '../infra/placements-repo';

/**
 * 19's `role on the engagement` from the level 14 mirrors in `staffing.candidate_features` (§4.5.1). 14 has no role
 * column of its own, and `senior_practitioner` is still a practitioner role on an engagement, so it maps down
 * [decided in build: derive from the mirrored level; reported to 14's document owner].
 */
export function roleFromLevel(level: string | null | undefined): PlacementRole {
  switch (level) {
    case 'referee':
    case 'standards_author':
    case 'panel_lead':
      return level;
    default:
      return 'practitioner';
  }
}

/**
 * A C4 performance ending that survived its account review: the notice cited `ENG-END/quality`, opened the review in
 * the same transaction (`ck_ending_notices__quality`) and became `effective` instead of `withdrawn` (§3.13). 19
 * renders `ended_after_review` from this instead of guessing at the reason category.
 */
export function upheldAfterReview(notice: NoticeRow | undefined): boolean {
  return notice !== undefined && notice.reasonCode === 'ENG-END/quality' && notice.accountReviewId !== null && notice.status === 'effective';
}

export const getPlacementSummary = defineQuery(GetPlacementSummary, {
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    const notices = await noticesWhere(ctx.tx, { placementId: p.id, statuses: ['effective', 'issued'] });
    const notice = notices.at(-1);
    const features = await findFeatures(ctx.tx, p.practitionerId);
    return ok({
      placementId: p.id,
      practitionerId: p.practitionerId,
      engagementId: p.engagementId,
      fieldId: p.fieldId,
      role: roleFromLevel(features?.level),
      startOn: p.startOn,
      endedOn: p.endedOn,
      endKind: p.endKind,
      endingReasonCategory: notice?.reasonCode ?? null,
      // The notice actually given once one is issued; the contractual notice until then (C2).
      noticeDays: notice?.noticeDaysGiven ?? p.noticeDays,
      upheldAfterReview: upheldAfterReview(notice),
    });
  },
});
