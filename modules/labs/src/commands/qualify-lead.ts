/** `labs.QualifyLead` (13 §5.1.1, §3.2): `contacted` → `qualified`. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getLead, moveLead } from '../infra/orgs-repo';
import { isStaffWith, staffCan } from './_shared';

export const QualifyLead = defineCommand({
  name: 'labs.QualifyLead',
  input: z.object({ leadId: z.uuid() }),
  output: z.object({ leadId: z.uuid(), status: z.literal('qualified') }),
  consequential: false,
  errors: labsCodes('LEAD_NOT_FOUND', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'leads:write'))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const lead = await getLead(w, input.leadId);
      if (!lead) return labsFail('LEAD_NOT_FOUND');
      if (!(await moveLead(w, lead.id, ['contacted'], { status: 'qualified' }))) return labsFail('INVALID_TRANSITION', { status: lead.status });
      await ctx.recordAudit({ action: 'edit', objectType: 'lead', objectId: lead.id, objectRef: lead.ref, details: { status: 'qualified' } });
      return ok({ leadId: lead.id, status: 'qualified' as const });
    });
  },
});
