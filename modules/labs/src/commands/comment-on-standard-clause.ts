/**
 * `labs.CommentOnStandardClause` (13 §5.1.4): comments, suggestions and clarification requests on a version (L-05,
 * L-13 "Propose clarification", A-09). `quality.lab_issue.resolved` with `standard_unclear` uses the system path.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CLAUSE_COMMENT_KINDS, clauseKeySchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { getStandard, getStandardVersion, insertClauseComment } from '../infra/standards-repo';
import { actorKindOf, isLabOrStaff, isSystemActor, requireAccess } from './_shared';

export const LAB_ISSUE_CONSUMER = 'labs.on_lab_issue_resolved';

export const CommentOnStandardClause = defineCommand({
  name: 'labs.CommentOnStandardClause',
  input: z.object({
    standardVersionId: z.uuid(),
    clauseKey: clauseKeySchema.nullable().default(null),
    kind: z.enum(CLAUSE_COMMENT_KINDS).default('comment'),
    body: z.string().trim().min(1).max(5000),
    parentCommentId: z.uuid().nullable().default(null),
    sourceLabIssueId: z.uuid().nullable().default(null),
  }),
  output: z.object({ commentId: z.uuid().nullable() }),
  consequential: false,
  errors: labsCodes(),
  authorize: (actor) => isLabOrStaff(actor) || isSystemActor(actor, LAB_ISSUE_CONSUMER),
  handler: async (ctx, input) => {
    const version = await getStandardVersion(ctx.tx, input.standardVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const standard = await getStandard(ctx.tx, version.standardId);
    if (!standard) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: ['standards:write', 'standards:read'], staff: 'standards:read' }, standard.labOrgId, standard.projectId);
    if (!access.ok) return access;
    if (ctx.actor.kind !== 'system' && input.sourceLabIssueId !== null) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const commentId = await insertClauseComment(w, {
        labOrgId: standard.labOrgId, standardId: standard.id, versionId: version.id, clauseKey: input.clauseKey, parentCommentId: input.parentCommentId, kind: input.kind,
        sourceLabIssueId: input.sourceLabIssueId, authorUserId: ctx.actor.userId, authorActorKind: ctx.actor.kind === 'system' ? 'system' : actorKindOf(ctx.actor), body: input.body,
      });
      if (commentId) await ctx.recordAudit({ action: 'create', objectType: 'standard_clause_comment', objectId: commentId, labOrgId: standard.labOrgId, projectId: standard.projectId, details: { kind: input.kind } });
      return ok({ commentId });
    });
  },
});
