/** quality.UpdateDraftIssue (16 §5.1; W-05): edit a draft issue while the review is open (same checks as raising). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { issueById, updateDraftIssue } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { validateIssueContent } from './issue-common';
import { issueBody } from './raise-review-issue';
import { categoriesOf, openReviewOfActor } from './review-common';

export const UpdateDraftIssue = defineCommand({
  name: 'quality.UpdateDraftIssue',
  input: issueBody.extend({ issueId: z.uuid() }),
  output: z.object({ issueId: z.uuid() }),
  consequential: false,
  errors: ['QUALITY.CLAUSE_NOT_IN_PINNED_VERSION', 'QUALITY.UNKNOWN_CATEGORY', 'QUALITY.COMMENT_TOO_SHORT', 'QUALITY.TONE_LINT'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const issue = await issueById(w, input.issueId);
      if (!issue || issue.status !== 'draft' || issue.deletedAt) return qfail('issueClosed');
      const rc = await openReviewOfActor(ctx, w, issue.reviewId, ['standard', 'escalation', 'challenge', 'item_adjudication']);
      if (!rc.ok) return rc;
      const valid = await validateIssueContent(ctx, { ...input, standardVersionId: rc.value.review.standardVersionId, categories: categoriesOf(rc.value.policy) });
      if (!valid.ok) return valid;
      return guarded(w, async (sql) => ((await updateDraftIssue(sql, input.issueId, input)) ? ok({ issueId: input.issueId }) : qfail('issueClosed')));
    }),
});
