/** quality.WithdrawIssue (16 §5.1, §3.3; W-05): the Referee withdraws an issue the author has seen, with a reason; never while challenged. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { insertIssueMessage, setIssueStatus } from '../infra/reviews';
import { guarded, storeText } from '../infra/sql';
import { qfail } from './common';
import { issueForActor } from './issue-common';

export const WithdrawIssue = defineCommand({
  name: 'quality.WithdrawIssue',
  input: z.object({ issueId: z.uuid(), reason: z.string().trim().min(10).max(2000) }),
  output: z.object({ issueId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  errors: ['QUALITY.ISSUE_UNDER_CHALLENGE'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const ic = await issueForActor(ctx, w, input.issueId);
      if (!ic.ok) return ic;
      if (ic.value.role !== 'referee') return qfail('notFound');
      if (ic.value.issue.status === 'challenged') return qfail('issueUnderChallenge');
      return guarded(w, async (sql) => {
        if (!(await setIssueStatus(sql, input.issueId, ['open', 'replied'], 'withdrawn', { withdrawnReason: input.reason }))) return qfail('invalidTransition');
        const hash = await storeText(sql, input.reason, ic.value.issue.labOrgId);
        await insertIssueMessage(sql, { labOrgId: ic.value.issue.labOrgId, issueId: input.issueId, authorKind: 'referee', authorUserId: ctx.actor.userId, messageKind: 'withdraw', editsMessageId: null, bodySha256: hash });
        return ok({ issueId: input.issueId, status: 'withdrawn' as const });
      });
    }),
});
