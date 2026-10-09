/**
 * quality.ReleaseReview (16 §5.1, §3.2; W-05; job quality.release_stale_reviews): ends an open reservation; the
 * assessment returns to the queue, draft issues are soft-deleted, and time already logged stays paid (C1).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { setAssessmentStatus } from '../infra/assessments';
import { endReview, reviewById, softDeleteDraftsOfReview } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';

export const ReleaseReview = defineCommand({
  name: 'quality.ReleaseReview',
  input: z.object({ reviewId: z.uuid() }),
  output: z.object({ released: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor) || isPractitioner(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const r = await reviewById(w, input.reviewId, true);
      if (!r || (!isSystem(ctx.actor) && r.refereePractitionerId !== ctx.actor.practitionerId)) return qfail('notFound');
      if (r.status !== 'in_progress') return ok({ released: false });
      return guarded(w, async (sql) => {
        await endReview(sql, r.id, 'released');
        await softDeleteDraftsOfReview(sql, r.id, ctx.now);
        if (r.reviewKind === 'standard') await setAssessmentStatus(sql, r.assessmentId, ['in_review'], 'awaiting_review');
        return ok({ released: true });
      });
    }),
});
