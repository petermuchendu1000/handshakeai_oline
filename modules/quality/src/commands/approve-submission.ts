/**
 * quality.ApproveSubmission (16 §5.1, §3.1; W-05): approve with a band (D-61) when no must-fix issue is open.
 * Blind-first reviews need the Referee's own verdict first. The challenge window opens (C10).
 */
import { defineCommand } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { approve } from './decide-common';
import { mustFixCount, openReviewOfActor } from './review-common';

export const ApproveSubmission = defineCommand({
  name: 'quality.ApproveSubmission',
  input: z.object({ reviewId: z.uuid(), band: z.enum(['below', 'approaching', 'meets', 'exceeds']).optional(), isExemplary: z.boolean().default(false) }),
  output: z.object({ reviewId: z.uuid(), assessmentStatus: z.string(), windowClosesAt: z.string() }),
  consequential: false,
  errors: ['QUALITY.MUST_FIX_OPEN', 'QUALITY.BAND_REQUIRED'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['standard', 'escalation']);
      if (!rc.ok) return rc;
      if (!input.band) return qfail('bandRequired');
      if (rc.value.review.blindFirst && !rc.value.review.ownVerdictRecordedAt) return qfail('invalidDecision', { reason: 'own_verdict_first' });
      const counts = await mustFixCount(w, input.reviewId);
      if (counts.open > 0) return qfail('mustFixOpen', { open: counts.open });
      return guarded(w, (sql) => approve(ctx, sql, rc.value, input.band as string, input.isExemplary));
    }),
});
