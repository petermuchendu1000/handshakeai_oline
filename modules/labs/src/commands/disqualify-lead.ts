/** `labs.DisqualifyLead` (13 §5.1.1, §3.2): `new`/`contacted` → `disqualified` with a reason; stops the clock if running. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { DISQUALIFY_REASONS } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { stopClock } from '../infra/clocks';
import { getLead, moveLead } from '../infra/orgs-repo';
import { isStaffWith, staffCan } from './_shared';

export const DisqualifyLead = defineCommand({
  name: 'labs.DisqualifyLead',
  input: z.object({ leadId: z.uuid(), reason: z.enum(DISQUALIFY_REASONS) }),
  output: z.object({ leadId: z.uuid(), status: z.literal('disqualified') }),
  consequential: false,
  errors: labsCodes('LEAD_NOT_FOUND', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'leads:write'))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const lead = await getLead(w, input.leadId);
      if (!lead) return labsFail('LEAD_NOT_FOUND');
      const wasNew = lead.status === 'new';
      if (!(await moveLead(w, lead.id, ['new', 'contacted'], { status: 'disqualified', disqualifiedReason: input.reason }))) return labsFail('INVALID_TRANSITION', { status: lead.status });
      if (wasNew && lead.slaClockId) {
        const stopped = await stopClock(w, lead.slaClockId, 'disqualified', { kind: 'staff', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
        if (!stopped.ok) return stopped;
      }
      // `practitioner_misrouted` sends the M-02 route email through 22's catalogue (no 13 event is defined for it; reported).
      await ctx.recordAudit({ action: 'edit', objectType: 'lead', objectId: lead.id, objectRef: lead.ref, details: { status: 'disqualified', reason: input.reason } });
      return ok({ leadId: lead.id, status: 'disqualified' as const });
    });
  },
});
