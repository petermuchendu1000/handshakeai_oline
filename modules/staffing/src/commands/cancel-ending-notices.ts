/** staffing.CancelEndingNotices (14 §3.12; A-10): a draft or pending batch is cancelled; its pending notices withdraw. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findBatch, noticesWhere, setBatchStatus, setNoticeStatus } from '../infra/endings-repo';
import { staffCan } from '../infra/scope';

export const CancelEndingNotices = defineCommand({
  name: 'staffing.CancelEndingNotices',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ status: z.literal('cancelled') }),
  consequential: false,
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const batch = await findBatch(ctx.tx, input.batchId);
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:write', batch.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    return ctx.asWriter('staffing', async (w) => {
      if (!(await setBatchStatus(w, batch.id, ['draft', 'pending_approval'], 'cancelled'))) return fail(STAFFING_ERRORS.invalidTransition);
      for (const n of await noticesWhere(w, { batchId: batch.id, statuses: ['pending', 'blocked'] })) await setNoticeStatus(w, n.id, ['pending', 'blocked'], 'withdrawn');
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice_batch', objectId: batch.id, labOrgId: batch.labOrgId, details: { status: 'cancelled' } });
      return ok({ status: 'cancelled' as const });
    });
  },
});
