/** `labs.DiscardEngagement` (13 §5.1.5, §3.13): a never-opened draft keeps its row, marked `staff_decision`; the listing stays unpublished. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { discardEngagement, getEngagement } from '../infra/engagements-repo';
import { isStaffWith, staffCan } from './_shared';

export const DiscardEngagement = defineCommand({
  name: 'labs.DiscardEngagement',
  input: z.object({ engagementId: z.uuid() }),
  output: z.object({ engagementId: z.uuid() }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', e.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      if (!(await discardEngagement(w, e.id))) return labsFail('INVALID_TRANSITION', { status: e.status });
      await ctx.recordAudit({ action: 'edit', objectType: 'engagement', objectId: e.id, labOrgId: e.labOrgId, projectId: e.projectId, details: { discarded: true } });
      return ok({ engagementId: e.id });
    });
  },
});
