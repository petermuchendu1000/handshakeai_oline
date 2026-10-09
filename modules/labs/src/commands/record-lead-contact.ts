/** `labs.RecordLeadContact` (13 §5.1.1, §3.2): `new` → `contacted`; stops `SLA-LEAD-REPLY`. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { stopClock } from '../infra/clocks';
import { getLead, moveLead } from '../infra/orgs-repo';
import { isStaffWith, staffCan, userOf } from './_shared';

export const RecordLeadContact = defineCommand({
  name: 'labs.RecordLeadContact',
  input: z.object({ leadId: z.uuid(), channel: z.enum(['email', 'call', 'meeting', 'other']) }),
  output: z.object({ leadId: z.uuid(), status: z.literal('contacted') }),
  consequential: false,
  errors: labsCodes('LEAD_NOT_FOUND', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'leads:write'))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const lead = await getLead(w, input.leadId);
      if (!lead) return labsFail('LEAD_NOT_FOUND');
      if (!(await moveLead(w, lead.id, ['new'], { status: 'contacted', ownerStaffUserId: userOf(ctx.actor) }))) return labsFail('INVALID_TRANSITION', { status: lead.status });
      if (lead.slaClockId) {
        const stopped = await stopClock(w, lead.slaClockId, 'contacted', { kind: 'staff', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
        if (!stopped.ok) return stopped;
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'lead', objectId: lead.id, objectRef: lead.ref, details: { status: 'contacted', channel: input.channel } });
      return ok({ leadId: lead.id, status: 'contacted' as const });
    });
  },
});
