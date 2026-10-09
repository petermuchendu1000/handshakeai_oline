/** staffing.AcknowledgeEndingNotice (14 §3.13; E-40): a receipt, not agreement; it never gates pay. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { acknowledge, findNotice } from '../infra/endings-repo';

export const AcknowledgeEndingNotice = defineCommand({
  name: 'staffing.AcknowledgeEndingNotice',
  input: z.object({ endingNoticeId: z.uuid() }),
  output: z.object({ acknowledged: z.boolean() }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const n = await findNotice(ctx.tx, input.endingNoticeId);
    if (!n || n.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (n.status !== 'issued') return fail(STAFFING_ERRORS.invalidTransition);
    return ctx.asWriter('staffing', async (w) => {
      const done = await acknowledge(w, n.id, ctx.now);
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice', objectId: n.id, objectRef: n.ref, labOrgId: n.labOrgId, details: { acknowledged: true } });
      return ok({ acknowledged: done });
    });
  },
});
