/**
 * quality.ExcludeAssessment (16 §5.1, §3.1; system on `work.problem_report.submitted`, `work.brief.voided`): open
 * assessments of the brief become `excluded`, their observations are excluded and an open review is voided. Time
 * already logged stays paid (15/17). Idempotent per (brief, reason).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { excludeObservationsForBrief, openAssessmentsForBrief, setAssessmentStatus } from '../infra/assessments';
import { endReview, reviewsForAssessment } from '../infra/reviews';
import { guarded } from '../infra/sql';

export const ExcludeAssessment = defineCommand({
  name: 'quality.ExcludeAssessment',
  input: z.object({ briefId: z.uuid(), reason: z.enum(['problem_report', 'brief_voided', 'item_withdrawn']) }),
  output: z.object({ excluded: z.number().int(), voidedReviews: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const open = await openAssessmentsForBrief(w, input.briefId);
      return guarded(w, async (sql) => {
        let voided = 0;
        for (const a of open) {
          for (const r of await reviewsForAssessment(w, a.id)) if (r.status === 'in_progress' && (await endReview(sql, r.id, 'voided'))) voided += 1;
          await setAssessmentStatus(sql, a.id, ['awaiting_review', 'in_review', 'rework_requested'], 'excluded', { excludedReason: input.reason, decidedAt: ctx.now });
        }
        await excludeObservationsForBrief(sql, open.map((a) => a.submissionId));
        return ok({ excluded: open.length, voidedReviews: voided });
      });
    }),
});
