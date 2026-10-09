/** `labs.ArchiveProject` (13 §5.1.2, §3.4): only while `scoping` or `contracting` and with no signed SOW. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { ARCHIVE_REASONS } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { archiveProject, getProject, insertPhaseChange } from '../infra/projects-repo';
import { listSowsForProject } from '../infra/sow-repo';
import { isStaffWith, staffCan } from './_shared';

export const ArchiveProject = defineCommand({
  name: 'labs.ArchiveProject',
  input: z.object({ projectId: z.uuid(), archiveReason: z.enum(ARCHIVE_REASONS) }),
  output: z.object({ projectId: z.uuid(), archived: z.literal(true) }),
  consequential: false,
  errors: labsCodes('PROJECT_HAS_SIGNED_SOW', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'projects:write', project.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      if ((await listSowsForProject(w, project.id)).some((s) => s.status === 'signed')) return labsFail('PROJECT_HAS_SIGNED_SOW');
      if (!(await archiveProject(w, project.id, input.archiveReason))) return labsFail('INVALID_TRANSITION', { phase: project.phase });
      await insertPhaseChange(w, { labOrgId: project.labOrgId, projectId: project.id, changeKind: 'archive', fromPhase: project.phase, toPhase: null, cause: 'command', causeEventId: null, reasonCode: null, decisionRecordId: null, actorKind: 'staff', recordedBy: ctx.actor.userId });
      await ctx.recordAudit({ action: 'edit', objectType: 'project', objectId: project.id, labOrgId: project.labOrgId, projectId: project.id, details: { archived: input.archiveReason } });
      return ok({ projectId: project.id, archived: true as const });
    });
  },
});
