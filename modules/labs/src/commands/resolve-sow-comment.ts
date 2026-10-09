/** `labs.ResolveSowComment` (13 §5.1.3): the comment's author or a delivery lead resolves a thread. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getSowComment, resolveSowComment } from '../infra/sow-repo';
import { isLabOrStaff, labCan, staffCan, userOf } from './_shared';

export const ResolveSowComment = defineCommand({
  name: 'labs.ResolveSowComment',
  input: z.object({ commentId: z.uuid() }),
  output: z.object({ commentId: z.uuid() }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const c = await getSowComment(ctx.tx, input.commentId);
    if (!c) return labsFail('NOT_FOUND');
    const isAuthor = c.authorUserId === ctx.actor.userId;
    const allowed = ctx.actor.kind === 'lab_member'
      ? isAuthor && ctx.actor.labOrgId === c.labOrgId && (await labCan(ctx.tx, c.labOrgId, 'sow_comments:write'))
      : isAuthor || (await staffCan(ctx.tx, 'sow:write', c.labOrgId));
    if (!allowed) return labsFail('FORBIDDEN');
    if (c.resolvedAt !== null) return labsFail('INVALID_TRANSITION');
    return ctx.asWriter('labs', async (w) => {
      if (!(await resolveSowComment(w, c.id, userOf(ctx.actor)))) return labsFail('INVALID_TRANSITION');
      await ctx.recordAudit({ action: 'edit', objectType: 'sow_comment', objectId: c.id, labOrgId: c.labOrgId, details: { resolved: true } });
      return ok({ commentId: c.id });
    });
  },
});
