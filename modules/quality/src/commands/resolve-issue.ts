/**
 * quality.ResolveIssue (16 §5.1, §3.3; W-05): on re-review, the Referee of the chain resolves an addressed issue of
 * the previous round.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { reReviewIssue } from './re-review';

export const ResolveIssue = defineCommand({
  name: 'quality.ResolveIssue',
  input: z.object({ issueId: z.uuid() }),
  output: z.object({ issueId: z.uuid(), status: z.literal('resolved') }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rr = await reReviewIssue(ctx, w, input.issueId);
      if (!rr.ok) return rr;
      return guarded(w, async (sql) => ((await setIssueStatus(sql, input.issueId, ['addressed'], 'resolved', { resolvedAt: ctx.now })) ? ok({ issueId: input.issueId, status: 'resolved' as const }) : qfail('invalidTransition')));
    }),
});
