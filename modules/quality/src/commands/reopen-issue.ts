/**
 * quality.ReopenIssue (16 §5.1, §3.3; W-05): on re-review an addressed issue that is not fixed goes back to `open`
 * and is carried forward into the current review as a draft (`carried_from_issue_id`), so approval stays blocked
 * while it is must-fix.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { insertIssue, setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { reReviewIssue } from './re-review';

export const ReopenIssue = defineCommand({
  name: 'quality.ReopenIssue',
  input: z.object({ issueId: z.uuid() }),
  output: z.object({ issueId: z.uuid(), carriedIssueId: z.uuid() }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rr = await reReviewIssue(ctx, w, input.issueId);
      if (!rr.ok) return rr;
      const { issue, current } = rr.value;
      return guarded(w, async (sql) => {
        if (!(await setIssueStatus(sql, input.issueId, ['addressed'], 'open'))) return qfail('invalidTransition');
        const carried = await insertIssue(sql, { labOrgId: issue.labOrgId, reviewId: current.id, anchorKind: issue.anchorKind, anchor: issue.anchor, categoryKey: issue.categoryKey, clauseId: issue.clauseId, standardVersionId: current.standardVersionId, severity: issue.severity, comment: issue.comment, suggestedCorrection: issue.suggestedCorrection, carriedFromIssueId: issue.id });
        return ok({ issueId: input.issueId, carriedIssueId: carried.id });
      });
    }),
});
