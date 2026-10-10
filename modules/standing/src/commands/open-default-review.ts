/**
 * `standing.OpenDefaultReview` (18 §3.1, §3.3; job `standing.open_default_reviews` every 15 min): when the response
 * window has passed with no appeal, a person who was not involved still decides by the promised date (STD-10). Also
 * the fallback for a withdrawn practitioner request after the window (§3.3).
 */
import { defineCommand, isSystem, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { newAppealRef, newUuid, reviewsPastWindow, setReviewStatus } from '../infra/case-repo';
import { appealSla, createAppeal } from './appeal-core';

export const OPEN_DEFAULT_REVIEWS_JOB = 'standing.open_default_reviews';

export const OpenDefaultReview = defineCommand({
  name: 'standing.OpenDefaultReview',
  consequential: false,
  input: z.object({ batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ opened: z.array(z.string()) }),
  authorize: (actor) => isSystem(actor, OPEN_DEFAULT_REVIEWS_JOB),
  handler: async (ctx, input) => {
    const due = await reviewsPastWindow(ctx.tx, input.batchSize, ctx.now);
    if (due.length === 0) return ok({ opened: [] });
    const sla = await appealSla(ctx);
    if (!sla.ok) return sla;
    return ctx.asWriter('standing', async (w) => {
      const opened: string[] = [];
      for (const review of due) {
        const created = await createAppeal(ctx, w, {
          id: await newUuid(w), ref: await newAppealRef(w, review.ref, 1), practitionerId: review.practitioner_id, subjectType: 'account_review',
          subjectId: review.id, accountReviewId: review.id, originalDrId: review.opened_dr_id, reviewLevel: 1, parentAppealId: null, origin: 'default_review',
          statementSha256: null, hasNewEvidence: false, isLate: false, lateReasonSha256: null, wantsCall: false, fieldId: null, requiresFieldQualification: false,
          exclusionFacts: [],
        }, sla.value);
        if (!created.ok) return created;
        await setReviewStatus(w, review.id, ['open', 'in_review'], 'in_review', { decidingAppealId: toUuid(created.value.appealId) });
        opened.push(created.value.ref);
      }
      return ok({ opened });
    });
  },
});
