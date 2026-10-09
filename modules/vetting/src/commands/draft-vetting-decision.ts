/**
 * vetting.DraftVettingDecision (12 §5.1, §3.4; A-03). A field-qualified reviewer drafts (or adopts a rule or remedy
 * draft): outcome, reason code, reasoning, what would change. The band is copied from the current result, never
 * typed; the capacity snapshot and the rendered practitioner preview (E-14/E-05 card and S-25) are stored, and
 * DecideApplication refuses a decision whose preview changed since (VETTING.PREVIEW_STALE).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { OUTCOMES, previewChecklist } from '../domain/decision';
import { getApplication } from '../infra/applications-repo';
import { getDraft, insertDraft, openDraftFor, updateDraft } from '../infra/decisions-repo';
import { applicationResult, fieldContext, needsSecondReview, panelCapacity, renderPreview, secondReviewFields } from './decision-service';
import { conflictCheck, errorsOf, isStaffWith, roleLabel, staffCan, vfail } from './support';

export const DraftVettingDecision = defineCommand({
  name: 'vetting.DraftVettingDecision',
  input: z.object({
    applicationId: z.uuid(),
    draftId: z.uuid().optional(),
    outcome: z.enum(OUTCOMES).exclude(['need_info']),
    reasonCode: z.string().regex(/^APP\/[a-z0-9_]+$/),
    reasoning: z.string().trim().min(1).max(5000),
    whatWouldChange: z.string().trim().max(1000).nullable().default(null),
    lockVersion: z.number().int().optional(),
  }),
  output: z.object({ draftId: z.uuid(), previewSnapshotSha256: z.string(), requiresSecondReview: z.boolean(), checklist: z.array(z.object({ key: z.string(), ok: z.boolean() })) }),
  consequential: false,
  errors: errorsOf('draftExists', 'invalidState', 'notFound', 'deciderNotFieldQualified', 'actorExcludedByConflict'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return vfail('notFound');
    let draft = input.draftId ? await getDraft(ctx.tx, input.draftId, true) : await openDraftFor(ctx.tx, app.id);
    const remedyOrRevision = draft !== null && (draft.origin === 'appeal_remedy' || draft.origin === 'result_revision');
    if (!(app.status === 'under_review' || app.status === 'information_requested' || (app.status === 'decided' && remedyOrRevision))) return vfail('invalidState', { status: app.status });
    if (!(await staffCan(ctx, 'applications:decide', app.fieldId))) return vfail('deciderNotFieldQualified');
    const conflict = await conflictCheck(ctx, app.id, app.practitionerId);
    if (!conflict.ok) return conflict;
    if (conflict.value.excluded) return vfail('actorExcludedByConflict');
    if (draft && draft.applicationId !== app.id) return vfail('notFound');
    if (draft && draft.status !== 'drafting') return vfail('draftExists', { draftId: draft.id, status: draft.status });
    // One open draft per application; another reviewer's draft is not silently taken over.
    if (draft && draft.origin === 'reviewer' && draft.preparedBy !== null && draft.preparedBy !== ctx.actor.userId) return vfail('draftExists', { draftId: draft.id });

    const result = await applicationResult(ctx, app);
    const field = await fieldContext(ctx, app.fieldId);
    const capacity = await panelCapacity(ctx, app.panelId);
    const fields = await secondReviewFields(ctx);
    const requiresSecondReview = needsSecondReview(input.outcome, field.lineage, fields, app.blockedReason === 'ts_hold');
    const label = roleLabel(ctx.actor, field.label);
    const preview = await renderPreview(ctx, app, { ...input, decidedByRoleLabel: label }, result, field.label ?? app.ref);
    if (!preview.ok) return preview;

    const values = {
      outcome: input.outcome,
      reasonCode: input.reasonCode,
      reasoning: input.reasoning,
      whatWouldChange: input.whatWouldChange,
      bandCode: result?.result.bandCode ?? null,
      qualificationResultId: result?.result.id ?? null,
      requiresSecondReview,
      previewSnapshotSha256: preview.value.sha256,
      capacitySnapshot: capacity ? { ...capacity } : null,
    };
    const draftId = await ctx.asWriter('vetting', async (w) => {
      if (draft) {
        const moved = await updateDraft(w, draft.id, { ...values, preparedBy: ctx.actor.userId }, input.lockVersion);
        return moved ? draft.id : null;
      }
      return insertDraft(w, { applicationId: app.id, origin: 'reviewer', ruleVersion: null, remedyId: null, requestedItems: null, preparedBy: ctx.actor.userId, ...values });
    });
    if (draftId === null) return vfail('invalidState', { reason: 'lock_version' });
    draft = null;
    return ok({
      draftId,
      previewSnapshotSha256: preview.value.sha256,
      requiresSecondReview,
      checklist: previewChecklist({ outcome: input.outcome, reasonCode: input.reasonCode, reasoning: input.reasoning, whatWouldChange: input.whatWouldChange, hasBand: result !== null, resultExists: result !== null }),
    });
  },
});
