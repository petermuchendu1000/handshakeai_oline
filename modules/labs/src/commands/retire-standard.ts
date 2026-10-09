/** `labs.RetireStandard` (13 §5.1.4, §3.8): only when every engagement using it has ended (or was a discarded draft). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { listEngagementsForProject } from '../infra/engagements-repo';
import { getStandard, retireStandard } from '../infra/standards-repo';
import { isStaffWith, staffCan } from './_shared';

export const RetireStandard = defineCommand({
  name: 'labs.RetireStandard',
  input: z.object({ standardId: z.uuid() }),
  output: z.object({ standardId: z.uuid(), status: z.literal('retired') }),
  consequential: false,
  errors: labsCodes('STANDARD_IN_USE', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const standard = await getStandard(ctx.tx, input.standardId);
    if (!standard) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'standards:write', standard.labOrgId))) return labsFail('FORBIDDEN');
    const using = (await listEngagementsForProject(ctx.tx, standard.projectId)).filter((e) => e.standardId === standard.id);
    const blocking = using.filter((e) => !(e.status === 'ended' || (e.status === 'draft' && e.closeReason === 'staff_decision')));
    if (blocking.length > 0) return labsFail('STANDARD_IN_USE', { engagements: blocking.length });
    return ctx.asWriter('labs', async (w) => {
      if (!(await retireStandard(w, standard.id))) return labsFail('INVALID_TRANSITION');
      await ctx.recordAudit({ action: 'edit', objectType: 'standard', objectId: standard.id, labOrgId: standard.labOrgId, projectId: standard.projectId, details: { status: 'retired' } });
      return ok({ standardId: standard.id, status: 'retired' as const });
    });
  },
});
