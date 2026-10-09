/** staffing.RejectEndingNotices (14 §3.12; A-10): the approver sends the batch back to draft with a reason (audited). */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { sha256Text } from '../infra/db';
import { findBatch, setBatchStatus } from '../infra/endings-repo';
import { staffCan } from '../infra/scope';

export const RejectEndingNotices = defineCommand({
  name: 'staffing.RejectEndingNotices',
  input: z.object({ batchId: z.uuid(), reasoning: z.string().trim().min(20).max(4000) }),
  output: z.object({ status: z.literal('draft') }),
  consequential: false,
  errors: [STAFFING_ERRORS.secondApproverConflict.code],
  authorize: staff('finance_approver', 'qa_lead'),
  handler: async (ctx, input) => {
    const batch = await findBatch(ctx.tx, input.batchId);
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:approve', batch.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (batch.preparedBy === ctx.actor.userId) return fail(STAFFING_ERRORS.secondApproverConflict);
    return ctx.asWriter('staffing', async (w) => {
      if (!(await setBatchStatus(w, batch.id, ['pending_approval'], 'draft'))) return fail(STAFFING_ERRORS.invalidTransition);
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice_batch', objectId: batch.id, labOrgId: batch.labOrgId, details: { status: 'draft', reason_sha256: await sha256Text(w, input.reasoning) } });
      return ok({ status: 'draft' as const });
    });
  },
});
