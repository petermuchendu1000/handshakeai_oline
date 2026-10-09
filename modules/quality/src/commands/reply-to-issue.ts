/**
 * quality.ReplyToIssue (16 §5.1, §3.3; W-05, E-27): a thread entry by the author, the Referee or the assigned second
 * Referee; an edit is a new row pointing at the edited one (visible history). Referee replies pass the tone lint.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { toneLint } from '../domain/review';
import { isPractitioner } from '../infra/access';
import { insertIssueMessage, messageById, setIssueStatus } from '../infra/reviews';
import { guarded, storeText } from '../infra/sql';
import { qfail } from './common';
import { issueForActor } from './issue-common';

export const ReplyToIssue = defineCommand({
  name: 'quality.ReplyToIssue',
  input: z.object({ issueId: z.uuid(), body: z.string().trim().min(1).max(5000), editsMessageId: z.uuid().optional() }),
  output: z.object({ messageId: z.uuid() }),
  consequential: false,
  errors: ['QUALITY.ISSUE_CLOSED', 'QUALITY.TONE_LINT'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const ic = await issueForActor(ctx, w, input.issueId);
      if (!ic.ok) return ic;
      const { issue, role } = ic.value;
      if (['withdrawn', 'resolved', 'accepted'].includes(issue.status)) return qfail('issueClosed');
      if (role !== 'author' && toneLint(input.body).length > 0) return qfail('toneLint');
      if (input.editsMessageId) {
        const edited = await messageById(w, input.editsMessageId);
        if (!edited || edited.issueId !== issue.id || edited.authorUserId !== ctx.actor.userId) return qfail('notFound');
      }
      return guarded(w, async (sql) => {
        const hash = await storeText(sql, input.body, issue.labOrgId);
        const messageId = await insertIssueMessage(sql, { labOrgId: issue.labOrgId, issueId: issue.id, authorKind: role, authorUserId: ctx.actor.userId, messageKind: input.editsMessageId ? 'edit' : 'reply', editsMessageId: input.editsMessageId ?? null, bodySha256: hash });
        if (issue.status === 'open') await setIssueStatus(sql, issue.id, ['open'], 'replied');
        return ok({ messageId });
      });
    }),
});
