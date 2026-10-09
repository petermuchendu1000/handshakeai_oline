/**
 * `standing.SaveAppealDraft` (18 §5.1; E-42 per-step autosave "Saved 14:20", drafts kept
 * `standing.appeal_draft_retention_days`). A stale revision returns `conflict` so the page shows the newer draft.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { appealDraftV1 } from '../domain/appeals';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, upsertDraft } from '../infra/case-repo';
import { readNumber } from '../infra/parameters';
import { ownDecisionRecord } from '../infra/subject-repo';
import { appealSubjectForDr } from '../domain/appeals';
import { isPractitioner } from './authorize';
import { uuidOf } from './shared';

export const SaveAppealDraft = defineCommand({
  name: 'standing.SaveAppealDraft',
  consequential: false,
  input: z.object({
    subject: z.object({ type: z.enum(['account_review', 'decision']), id: z.string().min(1) }),
    reviewLevel: z.union([z.literal(1), z.literal(2)]).default(1),
    step: z.number().int().min(1).max(3),
    content: appealDraftV1,
    /** 0 for the first save. */
    revision: z.number().int().min(0),
  }),
  output: z.object({ revision: z.number().int(), savedAt: z.string() }),
  errors: ['STANDING.SUBJECT_NOT_REVIEWABLE', 'STANDING.CONFLICT'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const id = uuidOf(input.subject.id);
    if (!id) return fail(STANDING_ERRORS.subjectNotReviewable);
    let subjectType: string;
    let subjectId: string;
    if (input.subject.type === 'account_review') {
      const review = await accountReview(ctx.tx, id);
      if (!review || review.practitioner_id !== practitionerId || review.kind !== 'review') return fail(STANDING_ERRORS.subjectNotReviewable);
      subjectType = 'account_review';
      subjectId = review.id;
    } else {
      const dr = await ownDecisionRecord(ctx.tx, id);
      const mapped = dr ? appealSubjectForDr(dr.subject_type) : null;
      if (!dr || !mapped) return fail(STANDING_ERRORS.subjectNotReviewable);
      subjectType = mapped;
      subjectId = dr.subject_id;
    }
    const days = await readNumber(ctx, 'standing.appeal_draft_retention_days');
    if (!days.ok) return days;
    const saved = await ctx.asWriter('standing', (w) =>
      upsertDraft(w, { practitionerId, subjectType, subjectId, level: input.reviewLevel, step: input.step, content: input.content as Record<string, unknown>, expectedRevision: input.revision, retentionDays: days.value }));
    if (!saved) return fail({ ...STANDING_ERRORS.conflict, details: { reason: 'draft_revision' } });
    return ok({ revision: saved.revision, savedAt: saved.updated_at });
  },
});
