/** `labs.WithdrawScope` (13 §5.1.2, §3.3): the lab withdraws a draft or returned scope; the project is archived (`lab_withdrew`). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { stopClock } from '../infra/clocks';
import { archiveProject, getProject, getScope, insertPhaseChange, moveScope } from '../infra/projects-repo';
import { isLabMember, labCan } from './_shared';

export const WithdrawScope = defineCommand({
  name: 'labs.WithdrawScope',
  input: z.object({ scopeId: z.uuid() }),
  output: z.object({ scopeId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isLabMember(actor),
  handler: async (ctx, input) => {
    const scope = await getScope(ctx.tx, input.scopeId);
    if (!scope || scope.labOrgId !== ctx.actor.labOrgId) return labsFail('NOT_FOUND');
    if (!(await labCan(ctx.tx, scope.labOrgId, 'projects:write', scope.projectId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      if (!(await moveScope(w, scope.id, ['draft', 'returned'], { status: 'withdrawn' }))) return labsFail('INVALID_TRANSITION', { status: scope.status });
      const project = await getProject(w, scope.projectId);
      if (project && project.archivedAt === null && (await archiveProject(w, project.id, 'lab_withdrew'))) {
        await insertPhaseChange(w, { labOrgId: scope.labOrgId, projectId: project.id, changeKind: 'archive', fromPhase: project.phase, toPhase: null, cause: 'command', causeEventId: null, reasonCode: null, decisionRecordId: null, actorKind: 'lab_member', recordedBy: ctx.actor.userId });
      }
      if (scope.slaClockId) await stopClock(w, scope.slaClockId, 'withdrawn', { kind: 'lab_member', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
      await ctx.recordAudit({ action: 'edit', objectType: 'project_scope', objectId: scope.id, labOrgId: scope.labOrgId, projectId: scope.projectId, details: { status: 'withdrawn' } });
      return ok({ scopeId: scope.id, status: 'withdrawn' as const });
    });
  },
});
