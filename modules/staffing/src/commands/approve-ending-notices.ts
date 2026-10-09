/**
 * staffing.ApproveEndingNotices (14 §3.12; A-10; Ops §0.5). The second person: a `finance_approver`, or a `qa_lead`
 * for `ENG-END/quality`; never the preparer. DR `ENG-END/approve_batch` with the second approver; the workflow then
 * issues each notice.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findBatch, setBatchStatus } from '../infra/endings-repo';
import { staffCan } from '../infra/scope';
import { runBatch } from './_endings';
import { decide } from './_shared';

export const ApproveEndingNotices = defineCommand({
  name: 'staffing.ApproveEndingNotices',
  input: z.object({ batchId: z.uuid(), reasoning: z.string().trim().min(20).max(4000) }),
  output: z.object({ status: z.string(), issued: z.number().int(), blocked: z.number().int() }),
  consequential: true,
  reasonFamily: 'ENG-END',
  commitments: ['C2'],
  errors: [STAFFING_ERRORS.secondApproverConflict.code],
  authorize: staff('finance_approver', 'qa_lead'),
  handler: async (ctx, input) => {
    const batch = await findBatch(ctx.tx, input.batchId);
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:approve', batch.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (batch.status !== 'pending_approval') return fail(STAFFING_ERRORS.invalidTransition);
    if (batch.preparedBy === ctx.actor.userId) return fail(STAFFING_ERRORS.secondApproverConflict);
    // Quality endings need a qa_lead; every other ending a finance_approver (14 §6.1).
    const needed = batch.reasonCode === 'ENG-END/quality' ? 'qa_lead' : 'finance_approver';
    if (!(ctx.actor.staffRoles ?? []).includes(needed)) return fail(STAFFING_ERRORS.secondApproverConflict);
    const dr = await decide(ctx, {
      action: 'ENG-END/approve_batch', reasonCode: batch.reasonCode, reasoning: input.reasoning, subject: { type: 'ending_notice_batch', id: batch.id }, labOrgId: batch.labOrgId,
      commitments: batch.reasonCode === 'ENG-END/quality' ? ['C2', 'C4'] : ['C2'], secondApproverUserId: ctx.actor.userId as string, facts: { prepared_by: batch.preparedBy },
    });
    if (!dr.ok) return dr;
    await ctx.asWriter('staffing', async (w) => {
      await setBatchStatus(w, batch.id, ['pending_approval'], 'approved', { approvedBy: ctx.actor.userId, approvalDrId: dr.value });
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice_batch', objectId: batch.id, labOrgId: batch.labOrgId, decisionRecordId: dr.value, details: { status: 'approved' } });
    });
    const pass = await runBatch(ctx, batch.id);
    return pass.ok ? ok(pass.value) : pass;
  },
});
