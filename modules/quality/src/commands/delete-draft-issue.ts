/** quality.DeleteDraftIssue (16 §5.1; W-05): soft-delete a draft; issues the author has seen are never deleted (Q-INV-14). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { issueById, softDeleteDraftIssue } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { openReviewOfActor } from './review-common';

export const DeleteDraftIssue = defineCommand({
  name: 'quality.DeleteDraftIssue',
  input: z.object({ issueId: z.uuid() }),
  output: z.object({ deleted: z.boolean() }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const issue = await issueById(w, input.issueId);
      if (!issue || issue.status !== 'draft') return qfail('issueClosed');
      const rc = await openReviewOfActor(ctx, w, issue.reviewId, ['standard', 'escalation', 'challenge', 'item_adjudication']);
      if (!rc.ok) return rc;
      return guarded(w, async (sql) => ok({ deleted: await softDeleteDraftIssue(sql, input.issueId, ctx.now) }));
    }),
});
