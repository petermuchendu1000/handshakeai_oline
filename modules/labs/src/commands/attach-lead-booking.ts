/** `labs.AttachLeadBooking` (13 §5.1.1): the Cal.com ACL attaches a booking UID to a lead (idempotent on the UID). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getLeadByRef, setLeadBooking } from '../infra/orgs-repo';
import { isSystemActor } from './_shared';

export const ATTACH_LEAD_BOOKING_CONSUMER = 'labs.on_calcom_booking_created';

export const AttachLeadBooking = defineCommand({
  name: 'labs.AttachLeadBooking',
  input: z.object({ leadRef: z.string().regex(/^LD-[0-9A-HJKMNP-TV-Z]{6}$/), bookingRef: z.string().min(1).max(200), startsAt: z.iso.datetime({ offset: true }).nullable().default(null) }),
  output: z.object({ leadId: z.uuid(), attached: z.boolean() }),
  consequential: false,
  errors: labsCodes('LEAD_NOT_FOUND'),
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const lead = await getLeadByRef(w, input.leadRef);
      if (!lead || lead.status === 'converted' || lead.status === 'disqualified') return labsFail('LEAD_NOT_FOUND');
      const attached = await setLeadBooking(w, lead.id, input.bookingRef);
      if (attached) await ctx.recordAudit({ action: 'edit', objectType: 'lead', objectId: lead.id, objectRef: lead.ref, details: { booking: 'attached' } });
      return ok({ leadId: lead.id, attached });
    }),
});
