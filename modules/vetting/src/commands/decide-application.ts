/**
 * vetting.DecideApplication (12 §5.1, §3.4, §4.4; A-03; C4, C7, C8). A field-qualified, unconflicted human reviewer
 * issues the draft, or sends it to a second reviewer (D-47 decline fields, T&S flag). Every guard of §3.4 runs here
 * and the capacity check runs again inside the transaction for an admit (VET-3).
 *
 * [decided in build] Declared `consequential: false`: the second-review branch issues nothing and so records no DR;
 * the issue branch always records `APP/<outcome>` through `issueDecision` (VET-1). Reported.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { checkDecide, type IssuableOutcome } from '../domain/decision';
import { getApplication } from '../infra/applications-repo';
import { getDraft, updateDraft } from '../infra/decisions-repo';
import { applicationResult, fieldContext, issueDecision, missingEvidence, needsSecondReview, panelCapacity, renderPreview, secondReviewFields } from './decision-service';
import { conflictCheck, errorsOf, isStaffWith, roleLabel, staffCan, vfail } from './support';

const DECIDE_ERRORS = errorsOf('panelAtCapacity', 'evidencePending', 'reasonRequired', 'whatWouldChangeRequired', 'bandMismatch', 'previewStale', 'deciderNotFieldQualified', 'actorExcludedByConflict', 'tsCosignRequired', 'invalidState', 'notFound', 'dependencyUnavailable');

export const DecideApplication = defineCommand({
  name: 'vetting.DecideApplication',
  input: z.object({ draftId: z.uuid(), previewSnapshotSha256: z.string().regex(/^[0-9a-f]{64}$/), lockVersion: z.number().int() }),
  output: z.object({ status: z.enum(['issued', 'awaiting_second_review']), decisionId: z.uuid().nullable(), decisionRecordRef: z.string().nullable() }),
  consequential: false,
  errors: DECIDE_ERRORS,
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    const draft = await getDraft(ctx.tx, input.draftId, true);
    if (!draft) return vfail('notFound');
    if (draft.status !== 'drafting') return vfail('invalidState', { status: draft.status });
    if (draft.lockVersion !== input.lockVersion) return vfail('previewStale', { reason: 'lock_version' });
    // AP4 / VET-12: rule and remedy drafts need a human preparer before they can be decided.
    if (draft.preparedBy === null || draft.preparedBy !== ctx.actor.userId) return vfail('invalidState', { reason: 'adopt_draft_first' });
    const app = await getApplication(ctx.tx, draft.applicationId, { forUpdate: true });
    if (!app) return vfail('notFound');
    const reconsideration = draft.origin === 'appeal_remedy' || draft.origin === 'result_revision';
    if (!(app.status === 'under_review' || app.status === 'information_requested' || (app.status === 'decided' && reconsideration))) return vfail('invalidState', { status: app.status });
    if (draft.outcome === 'need_info') return vfail('invalidState', { reason: 'use_request_more_information' });

    const fieldQualified = await staffCan(ctx, 'applications:decide', app.fieldId);
    const conflict = await conflictCheck(ctx, app.id, app.practitionerId);
    if (!conflict.ok) return conflict;
    const result = await applicationResult(ctx, app);
    const capacity = await panelCapacity(ctx, app.panelId);
    if (draft.outcome === 'admit' && capacity === null) return vfail('dependencyUnavailable', { query: 'staffing.GetPanelCapacity' });
    const field = await fieldContext(ctx, app.fieldId);
    const label = roleLabel(ctx.actor, field.label);
    const preview = await renderPreview(ctx, app, { outcome: draft.outcome, reasonCode: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange, decidedByRoleLabel: label }, result, field.label ?? app.ref);
    if (!preview.ok) return preview;
    const tsFlagged = app.blockedReason === 'ts_hold';
    const refusal = checkDecide({
      outcome: draft.outcome,
      reasonCode: draft.reasonCode,
      reasoning: draft.reasoning,
      whatWouldChange: draft.whatWouldChange,
      draftBand: draft.bandCode,
      currentResultBand: result?.result.bandCode ?? null,
      missingEvidence: await missingEvidence(ctx, app),
      previewGiven: input.previewSnapshotSha256,
      previewStored: draft.previewSnapshotSha256 === preview.value.sha256 ? draft.previewSnapshotSha256 : null,
      capacity,
      deciderFieldQualified: fieldQualified,
      deciderExcluded: conflict.value.excluded,
      tsFlagged,
      // T&S-flagged decisions always go to a ts_lead co-signature through the second review.
      tsCosigned: true,
    });
    if (refusal !== null) return vfail(camel(refusal), refusal === 'evidence_pending' ? { missing: await missingEvidence(ctx, app) } : undefined);

    if (needsSecondReview(draft.outcome, field.lineage, await secondReviewFields(ctx), tsFlagged)) {
      await ctx.asWriter('vetting', (w) => updateDraft(w, draft.id, { status: 'awaiting_second_review', requiresSecondReview: true }));
      await ctx.asWriter('vetting', (w) =>
        ctx.recordAudit({ action: 'edit', objectType: 'vetting_decision_draft', objectId: draft.id, subjectPractitionerId: app.practitionerId, details: { to: 'awaiting_second_review' } }).then(() => w),
      );
      return ok({ status: 'awaiting_second_review' as const, decisionId: null, decisionRecordRef: null });
    }

    const issued = await issueDecision(ctx, {
      app, draft, outcome: draft.outcome as IssuableOutcome, reasonCode: draft.reasonCode as string, reasoning: draft.reasoning as string, whatWouldChange: draft.whatWouldChange,
      result, capacity, decidedBy: ctx.actor.userId as string, decidedByRoleLabel: label, secondApproverId: null, drSecondApproverUserId: null,
      snapshot: { templateVersionId: preview.value.templateVersionId, channel: 'email', text: `${preview.value.subject}\n\n${preview.value.text}`, sha256: preview.value.sha256 },
      cause: draft.origin === 'appeal_remedy' ? 'appeal_outcome' : draft.origin === 'result_revision' ? 'result_revision' : 'initial',
      supersedesDecisionId: app.status === 'decided' ? app.currentDecisionId : null,
      remedyId: draft.remedyId,
      actorFieldId: app.fieldId,
      ...(draft.ruleVersion ? { proposedByRule: draft.ruleVersion } : {}),
    });
    if (!issued.ok) return issued;
    return ok({ status: 'issued' as const, decisionId: issued.value.decisionId, decisionRecordRef: issued.value.decisionRecordRef });
  },
});

export function camel<T extends string>(snake: T): Parameters<typeof vfail>[0] {
  return snake.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase()) as Parameters<typeof vfail>[0];
}
