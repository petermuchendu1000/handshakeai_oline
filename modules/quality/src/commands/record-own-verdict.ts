/**
 * quality.RecordOwnVerdict (16 §5.1, §3.2; W-05): blind-first — the Referee records their own verdict before the
 * author's is revealed; it becomes an independent observation (16 §4.8.3 rule 2).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import type { BriefType } from '../domain/agreement';
import { isPractitioner } from '../infra/access';
import { upsertObservations } from '../infra/assessments';
import { recordOwnVerdict } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { project } from './projection';
import { openReviewOfActor } from './review-common';

export const RecordOwnVerdict = defineCommand({
  name: 'quality.RecordOwnVerdict',
  input: z.object({ reviewId: z.uuid(), answers: z.record(z.string(), z.unknown()) }),
  output: z.object({ reviewId: z.uuid(), revealedAt: z.string() }),
  consequential: false,
  errors: ['QUALITY.ALREADY_REVEALED'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['standard', 'escalation', 'challenge', 'double_blind', 'item_adjudication']);
      if (!rc.ok) return rc;
      if (!rc.value.review.blindFirst) return qfail('invalidDecision', { reason: 'not_blind_first' });
      if (rc.value.review.ownVerdictRecordedAt) return qfail('alreadyRevealed');
      const a = rc.value.assessment;
      return guarded(w, async (sql) => {
        if (!(await recordOwnVerdict(sql, input.reviewId, input.answers, ctx.now))) return qfail('alreadyRevealed');
        await upsertObservations(sql, project({
          labOrgId: a.labOrgId, projectId: rc.value.policy?.projectId ?? null, engagementId: a.engagementId, itemId: a.itemId, briefType: a.briefType as BriefType,
          purpose: a.purpose, standardVersionId: a.standardVersionId, fieldId: a.fieldId, raterPractitionerId: rc.value.review.refereePractitionerId,
          raterRole: rc.value.review.reviewKind === 'double_blind' ? 'double_blind_referee' : 'referee', sourceType: 'review', sourceId: input.reviewId,
          revisionNo: null, isIndependent: true, observedAt: ctx.now,
        }, input.answers));
        return ok({ reviewId: input.reviewId, revealedAt: ctx.now });
      });
    }),
});
