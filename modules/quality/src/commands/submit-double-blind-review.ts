/**
 * quality.SubmitDoubleBlindReview (16 §5.1, §4.2 step 3; W-05): a non-decisive, blind second review that never
 * reaches the author (Q-INV-7) and feeds inter-Referee agreement (§4.8.9).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import type { BriefType } from '../domain/agreement';
import { isPractitioner } from '../infra/access';
import { upsertObservations } from '../infra/assessments';
import { decideReview } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { decisionObservation } from './decide-common';
import { project } from './projection';
import { openReviewOfActor } from './review-common';

export const SubmitDoubleBlindReview = defineCommand({
  name: 'quality.SubmitDoubleBlindReview',
  input: z.object({ reviewId: z.uuid(), answers: z.record(z.string(), z.unknown()).default({}), decision: z.enum(['approve', 'rework']) }),
  output: z.object({ reviewId: z.uuid() }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['double_blind']);
      if (!rc.ok) return rc;
      const a = rc.value.assessment;
      return guarded(w, async (sql) => {
        if (!(await decideReview(sql, input.reviewId, { decision: input.decision === 'approve' ? 'approved' : 'rework_requested', band: null, outcomeType: input.decision === 'approve' ? 'approved' : 'returned_for_rework', coverMessage: null, isExemplary: false, decidedAt: ctx.now }))) return qfail('invalidTransition');
        if (!rc.value.review.ownVerdictRecordedAt && Object.keys(input.answers).length > 0) {
          await upsertObservations(sql, project({
            labOrgId: a.labOrgId, projectId: rc.value.policy?.projectId ?? null, engagementId: a.engagementId, itemId: a.itemId, briefType: a.briefType as BriefType,
            purpose: a.purpose, standardVersionId: a.standardVersionId, fieldId: a.fieldId, raterPractitionerId: rc.value.review.refereePractitionerId,
            raterRole: 'double_blind_referee', sourceType: 'review', sourceId: input.reviewId, revisionNo: null, isIndependent: true, observedAt: ctx.now,
          }, input.answers));
        }
        await decisionObservation(ctx, sql, rc.value, input.decision);
        return ok({ reviewId: input.reviewId });
      });
    }),
});
