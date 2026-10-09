/** `labs.CommentOnSowClause` (13 §5.1.3, §4.3 item 3): a clause-anchored thread; threads follow `clause_key` across versions. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { clauseKeySchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { getSow, getSowVersion, insertSowComment } from '../infra/sow-repo';
import { actorKindOf, isLabOrStaff, requireAccess, userOf } from './_shared';

export const CommentOnSowClause = defineCommand({
  name: 'labs.CommentOnSowClause',
  input: z.object({ sowVersionId: z.uuid(), clauseKey: clauseKeySchema, body: z.string().trim().min(1).max(5000), parentCommentId: z.uuid().nullable().default(null) }),
  output: z.object({ commentId: z.uuid() }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const sow = await getSow(ctx.tx, version.sowId);
    if (!sow) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'sow_comments:write', staff: 'sow_comments:write' }, version.labOrgId, sow.projectId);
    if (!access.ok) return access;
    if (version.status === 'withdrawn') return labsFail('INVALID_TRANSITION', { status: version.status });
    return ctx.asWriter('labs', async (w) => {
      const commentId = await insertSowComment(w, { labOrgId: version.labOrgId, sowVersionId: version.id, clauseKey: input.clauseKey, parentCommentId: input.parentCommentId, authorUserId: userOf(ctx.actor), authorActorKind: actorKindOf(ctx.actor) === 'staff' ? 'staff' : 'lab_member', body: input.body, isChangeRequest: false });
      await ctx.recordAudit({ action: 'create', objectType: 'sow_comment', objectId: commentId, labOrgId: version.labOrgId, projectId: sow.projectId, details: { clause_key: input.clauseKey } });
      return ok({ commentId });
    });
  },
});
