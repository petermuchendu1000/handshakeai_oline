/**
 * staffing.IssueEndingNotices (14 §3.12, §4.10; A-10). The preparer confirms the preview checklist (Ops §0.7); every
 * placement in scope has a computed row; quality endings carry evidence. Without a second-approver condition the
 * batch is approved with DR `ENG-END/approve_batch` and the workflow issues each notice; otherwise it waits in
 * `pending_approval` for ApproveEndingNotices.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findBatch, noticesWhere, setBatchStatus } from '../infra/endings-repo';
import { placementsWhere } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { runBatch } from './_endings';
import { decide } from './_shared';

export const PREVIEW_CHECKLIST = ['dates_checked', 'wind_down_checked', 'practitioner_preview_read', 'contact_named', 'open_reviews_checked'] as const;

export const IssueEndingNotices = defineCommand({
  name: 'staffing.IssueEndingNotices',
  input: z.object({ batchId: z.uuid(), checklist: z.object(Object.fromEntries(PREVIEW_CHECKLIST.map((k) => [k, z.boolean()])) as Record<(typeof PREVIEW_CHECKLIST)[number], z.ZodBoolean>), reasoning: z.string().trim().min(20).max(4000) }),
  output: z.object({ status: z.string(), issued: z.number().int(), blocked: z.number().int() }),
  // DR `ENG-END/approve_batch` when no second approver is needed; a batch waiting for one records nothing yet.
  consequential: false,
  commitments: ['C2'],
  errors: [STAFFING_ERRORS.previewChecklistFailed.code, STAFFING_ERRORS.evidenceRequired.code],
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const batch = await findBatch(ctx.tx, input.batchId);
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:write', batch.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (batch.status !== 'draft') return fail(STAFFING_ERRORS.invalidTransition);
    const unchecked = PREVIEW_CHECKLIST.filter((k) => !input.checklist[k]);
    const notices = await noticesWhere(ctx.tx, { batchId: batch.id });
    const live = (await placementsWhere(ctx.tx, { projectId: batch.projectId, statuses: ['onboarding', 'active'] })).filter((p) => batch.engagementId === null || p.engagementId === batch.engagementId);
    const covered = batch.scope === 'named' || live.every((p) => notices.some((n) => n.placementId === p.id));
    if (unchecked.length > 0 || notices.length === 0 || !covered) return fail({ ...STAFFING_ERRORS.previewChecklistFailed, details: { unchecked: unchecked.join(','), uncomputed: !covered } });
    if (batch.reasonCode === 'ENG-END/quality' && notices.some((n) => n.evidenceIds.length === 0)) return fail(STAFFING_ERRORS.evidenceRequired);
    if (batch.requiresSecondApprover) {
      await ctx.asWriter('staffing', async (w) => {
        await setBatchStatus(w, batch.id, ['draft'], 'pending_approval');
        await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice_batch', objectId: batch.id, labOrgId: batch.labOrgId, details: { status: 'pending_approval' } });
      });
      return ok({ status: 'pending_approval', issued: 0, blocked: 0 });
    }
    const dr = await decide(ctx, {
      action: 'ENG-END/approve_batch', reasonCode: batch.reasonCode, reasoning: input.reasoning, subject: { type: 'ending_notice_batch', id: batch.id },
      labOrgId: batch.labOrgId, commitments: ['C2'], facts: { notices: notices.length, total_wind_down_minor: batch.totalWindDownMinor, currency: batch.currency },
    });
    if (!dr.ok) return dr;
    await ctx.asWriter('staffing', (w) => setBatchStatus(w, batch.id, ['draft'], 'approved', { approvalDrId: dr.value }));
    const pass = await runBatch(ctx, batch.id);
    return pass.ok ? ok(pass.value) : pass;
  },
});
