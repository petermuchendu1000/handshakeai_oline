/**
 * quality.EscalateReview (16 §5.1, §3.1; W-05): to a second Referee or a Standards Author with a reason (Standard
 * gap, outside sub-specialty, conflict of interest — never counted against the Referee, overlap disagreement).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { ESCALATION_REASONS } from '../domain/review';
import { isPractitioner } from '../infra/access';
import { guarded } from '../infra/sql';
import { escalate, openReviewOfActor } from './review-common';

export const EscalateReview = defineCommand({
  name: 'quality.EscalateReview',
  input: z.object({ reviewId: z.uuid(), reason: z.enum(ESCALATION_REASONS), to: z.enum(['second_referee', 'standards_author']) }),
  output: z.object({ reviewId: z.uuid(), assessmentStatus: z.literal('escalated') }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['standard', 'item_adjudication']);
      if (!rc.ok) return rc;
      return guarded(w, async (sql) => {
        const e = await escalate(ctx, sql, rc.value, input.reason, input.to);
        if (!e.ok) return e;
        return ok({ reviewId: input.reviewId, assessmentStatus: 'escalated' as const });
      });
    }),
});
