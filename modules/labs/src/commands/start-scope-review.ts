/** `labs.StartScopeReview` (13 §5.1.2, §3.3): a delivery lead takes a submitted scope into review. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getScope, moveScope } from '../infra/projects-repo';
import { isStaffWith, staffCan, userOf } from './_shared';

export const StartScopeReview = defineCommand({
  name: 'labs.StartScopeReview',
  input: z.object({ scopeId: z.uuid() }),
  output: z.object({ scopeId: z.uuid(), status: z.literal('in_review') }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const scope = await getScope(ctx.tx, input.scopeId);
    if (!scope) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'projects:write', scope.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      if (!(await moveScope(w, scope.id, ['submitted'], { status: 'in_review', reviewer: userOf(ctx.actor) }))) return labsFail('INVALID_TRANSITION', { status: scope.status });
      await ctx.recordAudit({ action: 'edit', objectType: 'project_scope', objectId: scope.id, labOrgId: scope.labOrgId, projectId: scope.projectId, details: { status: 'in_review' } });
      return ok({ scopeId: scope.id, status: 'in_review' as const });
    });
  },
});
