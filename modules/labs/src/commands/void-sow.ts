/** `labs.VoidSow` (13 §5.1.3, §3.6): a lineage with no signed version is voided; its open versions are withdrawn. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getSow, listSowVersions, moveVersion, voidSow } from '../infra/sow-repo';
import { isStaffWith, staffCan } from './_shared';

export const VoidSow = defineCommand({
  name: 'labs.VoidSow',
  input: z.object({ sowId: z.uuid(), reason: z.string().trim().min(5).max(2000) }),
  output: z.object({ sowId: z.uuid(), status: z.literal('void') }),
  consequential: false,
  errors: labsCodes('SOW_ALREADY_SIGNED'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const sow = await getSow(ctx.tx, input.sowId);
    if (!sow) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'sow:write', sow.labOrgId))) return labsFail('FORBIDDEN');
    if (sow.status === 'signed') return labsFail('SOW_ALREADY_SIGNED');
    return ctx.asWriter('labs', async (w) => {
      for (const v of await listSowVersions(w, sow.id)) {
        if (v.status === 'sent' || v.status === 'changes_requested') await moveVersion(w, v.id, [v.status], 'withdrawn', input.reason);
      }
      if (!(await voidSow(w, sow.id))) return labsFail('SOW_ALREADY_SIGNED');
      await ctx.recordAudit({ action: 'edit', objectType: 'sow', objectId: sow.id, labOrgId: sow.labOrgId, projectId: sow.projectId, clientVisibility: 'visible', details: { status: 'void' } });
      return ok({ sowId: sow.id, status: 'void' as const });
    });
  },
});
