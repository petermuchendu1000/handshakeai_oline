/** quality.MarkIssueAddressed (16 §5.1, §3.3; W-01, E-27): the author marks a must-fix issue addressed during rework. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { insertIssueMessage, setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { issueForActor } from './issue-common';

export const MarkIssueAddressed = defineCommand({
  name: 'quality.MarkIssueAddressed',
  input: z.object({ issueId: z.uuid() }),
  output: z.object({ issueId: z.uuid(), status: z.literal('addressed') }),
  consequential: false,
  errors: ['QUALITY.NOT_IN_REWORK'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const ic = await issueForActor(ctx, w, input.issueId);
      if (!ic.ok) return ic;
      if (ic.value.role !== 'author') return qfail('notFound');
      if (ic.value.assessment.status !== 'rework_requested' || ic.value.issue.severity !== 'must_fix') return qfail('notInRework');
      return guarded(w, async (sql) => {
        if (!(await setIssueStatus(sql, input.issueId, ['open', 'replied'], 'addressed'))) return qfail('invalidTransition');
        await insertIssueMessage(sql, { labOrgId: ic.value.issue.labOrgId, issueId: input.issueId, authorKind: 'author', authorUserId: ctx.actor.userId, messageKind: 'mark_addressed', editsMessageId: null, bodySha256: null });
        return ok({ issueId: input.issueId, status: 'addressed' as const });
      });
    }),
});
