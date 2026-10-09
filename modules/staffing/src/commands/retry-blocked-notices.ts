/** staffing.RetryBlockedNotices (14 §3.12, §3.13; A-10): blocked notices go back to pending and the step runs again. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findBatch, noticesWhere, setNoticeStatus } from '../infra/endings-repo';
import { staffCan } from '../infra/scope';
import { runBatch } from './_endings';

export const RetryBlockedNotices = defineCommand({
  name: 'staffing.RetryBlockedNotices',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ status: z.string(), issued: z.number().int(), blocked: z.number().int() }),
  consequential: false,
  errors: [STAFFING_ERRORS.windDownUnavailable.code],
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const batch = await findBatch(ctx.tx, input.batchId);
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:write', batch.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    const blocked = await noticesWhere(ctx.tx, { batchId: batch.id, statuses: ['blocked'] });
    if (blocked.length === 0) return fail(STAFFING_ERRORS.invalidTransition);
    await ctx.asWriter('staffing', async (w) => {
      for (const n of blocked) await setNoticeStatus(w, n.id, ['blocked'], 'pending');
    });
    const r = await runBatch(ctx, batch.id);
    return r.ok ? ok(r.value) : r;
  },
});
