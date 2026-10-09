/**
 * quality.ReportIssueComment (16 §5.1; E-27, A-12): the author reports an unprofessional comment for the QA lead.
 * If the QA lead upholds it a `comment_reported` calibration flag follows (FlagRefereeCalibration); nothing happens
 * automatically to the Referee (C4).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { insertIssueMessage, messageById } from '../infra/reviews';
import { guarded, q, storeText } from '../infra/sql';
import { qfail } from './common';
import { issueForActor } from './issue-common';

export const ReportIssueComment = defineCommand({
  name: 'quality.ReportIssueComment',
  input: z.object({ issueId: z.uuid(), messageId: z.uuid().optional(), reason: z.string().trim().min(10).max(2000) }),
  output: z.object({ reportId: z.uuid(), existing: z.boolean() }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const ic = await issueForActor(ctx, w, input.issueId);
      if (!ic.ok) return ic;
      if (ic.value.role !== 'author') return qfail('notFound');
      if (input.messageId) {
        const m = await messageById(w, input.messageId);
        if (!m || m.issueId !== input.issueId) return qfail('notFound');
      }
      const prior = await q(w)<{ id: string }[]>`select id from quality.issue_messages where issue_id = ${input.issueId} and message_kind = 'report_comment' and author_user_id = ${ctx.actor.userId}`;
      if (prior[0]) return ok({ reportId: prior[0].id, existing: true });
      return guarded(w, async (sql) => {
        const hash = await storeText(sql, input.reason, ic.value.issue.labOrgId);
        const id = await insertIssueMessage(sql, { labOrgId: ic.value.issue.labOrgId, issueId: input.issueId, authorKind: 'author', authorUserId: ctx.actor.userId, messageKind: 'report_comment', editsMessageId: null, bodySha256: hash });
        return ok({ reportId: id, existing: false });
      });
    }),
});
