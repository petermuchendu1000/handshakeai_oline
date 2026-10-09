/** `labs.SetProjectBillingRef` (13 §5.1.2): the lab's purchase-order number for a project (L-22). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getProject, setPoNumber } from '../infra/projects-repo';
import { isLabOrStaff, requireAccess } from './_shared';

export const SetProjectBillingRef = defineCommand({
  name: 'labs.SetProjectBillingRef',
  input: z.object({ projectId: z.uuid(), poNumber: z.string().trim().min(1).max(100).nullable(), lockVersion: z.number().int().nonnegative() }),
  output: z.object({ projectId: z.uuid() }),
  consequential: false,
  errors: labsCodes('CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'billing:configure', staff: 'billing:configure' }, project.labOrgId);
    if (!access.ok) return access;
    return ctx.asWriter('labs', async (w) => {
      if (!(await setPoNumber(w, project.id, input.lockVersion, input.poNumber))) return labsFail('CONFLICT');
      await ctx.recordAudit({ action: 'edit', objectType: 'project', objectId: project.id, labOrgId: project.labOrgId, projectId: project.id, details: { po_number: input.poNumber === null ? 'cleared' : 'set' } });
      return ok({ projectId: project.id });
    });
  },
});
