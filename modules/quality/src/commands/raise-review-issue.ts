/**
 * quality.RaiseReviewIssue (16 §5.1, §3.3; W-05): a draft issue pinned to the submission, citing a clause of the
 * pinned Standard version (C3) and a category from the policy list; must-fix comments need ≥ 15 words and pass the
 * tone lint. Drafts stay editable until the decision.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { ANCHOR_KINDS } from '../domain/review';
import { isPractitioner } from '../infra/access';
import { insertIssue } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { validateIssueContent } from './issue-common';
import { categoriesOf, openReviewOfActor } from './review-common';

export const issueBody = z.object({
  anchorKind: z.enum(ANCHOR_KINDS),
  anchor: z.record(z.string(), z.unknown()).default({}),
  categoryKey: z.string().regex(/^[a-z0-9_.-]{1,64}$/),
  clauseId: z.uuid(),
  severity: z.enum(['must_fix', 'note']),
  comment: z.string().trim().min(1).max(5000),
  suggestedCorrection: z.string().trim().max(2000).nullable().default(null),
});

export const RaiseReviewIssue = defineCommand({
  name: 'quality.RaiseReviewIssue',
  input: issueBody.extend({ reviewId: z.uuid() }),
  output: z.object({ issueId: z.uuid(), issueNo: z.number().int() }),
  consequential: false,
  errors: ['QUALITY.CLAUSE_NOT_IN_PINNED_VERSION', 'QUALITY.UNKNOWN_CATEGORY', 'QUALITY.COMMENT_TOO_SHORT', 'QUALITY.TONE_LINT'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['standard', 'escalation', 'challenge', 'item_adjudication']);
      if (!rc.ok) return rc;
      const valid = await validateIssueContent(ctx, { ...input, standardVersionId: rc.value.review.standardVersionId, categories: categoriesOf(rc.value.policy) });
      if (!valid.ok) return valid;
      return guarded(w, async (sql) => {
        const created = await insertIssue(sql, { ...input, labOrgId: rc.value.review.labOrgId, standardVersionId: rc.value.review.standardVersionId });
        return ok({ issueId: created.id, issueNo: created.issueNo });
      });
    }),
});
