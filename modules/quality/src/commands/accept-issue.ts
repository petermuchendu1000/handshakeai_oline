/** quality.AcceptIssue (16 §5.1, §3.3; E-27): "Accept as noted" / "Mark as understood" closes the author's side. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { insertIssueMessage, setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { issueForActor } from './issue-common';

export const AcceptIssue = defineCommand({
  name: 'quality.AcceptIssue',
  input: z.object({ issueId: z.uuid() }),
  output: z.object({ issueId: z.uuid(), status: z.literal('accepted') }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const ic = await issueForActor(ctx, w, input.issueId);
      if (!ic.ok) return ic;
      if (ic.value.role !== 'author') return qfail('notFound');
      return guarded(w, async (sql) => {
        if (!(await setIssueStatus(sql, input.issueId, ['open', 'replied'], 'accepted'))) return qfail('invalidTransition');
        await insertIssueMessage(sql, { labOrgId: ic.value.issue.labOrgId, issueId: input.issueId, authorKind: 'author', authorUserId: ctx.actor.userId, messageKind: 'accept_as_noted', editsMessageId: null, bodySha256: null });
        return ok({ issueId: input.issueId, status: 'accepted' as const });
      });
    }),
});
