/**
 * vetting.ApproveVettingDecision (12 §5.1, §3.4; D-47, VET-13). A second field-qualified, unconflicted reviewer (a
 * `ts_lead` for T&S-flagged applicants) approves a draft awaiting second review. The decision names the preparer as
 * `decided_by` and the approver as `second_approver_id`; the DR is recorded by the approver with the preparer as its
 * second person.
 */
import { defineCommand, hasStaffRole, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { checkApprover, checkDecide, type IssuableOutcome } from '../domain/decision';
import { getApplication } from '../infra/applications-repo';
import { getDraft } from '../infra/decisions-repo';
import { camel } from './decide-application';
import { applicationResult, fieldContext, issueDecision, missingEvidence, panelCapacity, renderPreview } from './decision-service';
import { conflictCheck, errorsOf, isStaffWith, roleLabel, staffCan, vfail } from './support';

export const ApproveVettingDecision = defineCommand({
  name: 'vetting.ApproveVettingDecision',
  input: z.object({ draftId: z.uuid(), lockVersion: z.number().int() }),
  output: z.object({ decisionId: z.uuid(), decisionRecordRef: z.string() }),
  consequential: true,
  reasonFamily: 'APP',
  errors: errorsOf('samePersonCannotApprove', 'panelAtCapacity', 'evidencePending', 'reasonRequired', 'whatWouldChangeRequired', 'bandMismatch', 'previewStale', 'deciderNotFieldQualified', 'actorExcludedByConflict', 'tsCosignRequired', 'invalidState', 'notFound', 'dependencyUnavailable'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    const draft = await getDraft(ctx.tx, input.draftId, true);
    if (!draft) return vfail('notFound');
    if (draft.status !== 'awaiting_second_review') return vfail('invalidState', { status: draft.status });
    if (draft.lockVersion !== input.lockVersion) return vfail('previewStale', { reason: 'lock_version' });
    const app = await getApplication(ctx.tx, draft.applicationId, { forUpdate: true });
    if (!app) return vfail('notFound');
    const tsFlagged = app.blockedReason === 'ts_hold';
    const approver = checkApprover({ preparedBy: draft.preparedBy, approverId: ctx.actor.userId as string, tsFlagged, approverIsTsLead: hasStaffRole(ctx.actor, 'ts_lead') });
    if (approver !== null) return vfail(camel(approver));
    const conflict = await conflictCheck(ctx, app.id, app.practitionerId);
    if (!conflict.ok) return conflict;
    const result = await applicationResult(ctx, app);
    const capacity = await panelCapacity(ctx, app.panelId);
    if (draft.outcome === 'admit' && capacity === null) return vfail('dependencyUnavailable', { query: 'staffing.GetPanelCapacity' });
    const field = await fieldContext(ctx, app.fieldId);
    // The practitioner sees the preparer's role (the person who wrote the reasons), as previewed.
    const preview = await renderPreview(ctx, app, { outcome: draft.outcome, reasonCode: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange, decidedByRoleLabel: roleLabel({ ...ctx.actor, staffRoles: ['vetting_reviewer'] }, field.label) }, result, field.label ?? app.ref);
    if (!preview.ok) return preview;
    const refusal = checkDecide({
      outcome: draft.outcome, reasonCode: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange, draftBand: draft.bandCode,
      currentResultBand: result?.result.bandCode ?? null, missingEvidence: await missingEvidence(ctx, app), previewGiven: draft.previewSnapshotSha256 ?? '',
      previewStored: draft.previewSnapshotSha256 === preview.value.sha256 ? draft.previewSnapshotSha256 : null, capacity,
      deciderFieldQualified: await staffCan(ctx, 'applications:decide', app.fieldId), deciderExcluded: conflict.value.excluded, tsFlagged, tsCosigned: hasStaffRole(ctx.actor, 'ts_lead'),
    });
    if (refusal !== null) return vfail(camel(refusal));
    const issued = await issueDecision(ctx, {
      app, draft, outcome: draft.outcome as IssuableOutcome, reasonCode: draft.reasonCode as string, reasoning: draft.reasoning as string, whatWouldChange: draft.whatWouldChange,
      result, capacity, decidedBy: draft.preparedBy as string, decidedByRoleLabel: roleLabel({ ...ctx.actor, staffRoles: ['vetting_reviewer'] }, field.label),
      secondApproverId: ctx.actor.userId as string, drSecondApproverUserId: draft.preparedBy,
      snapshot: { templateVersionId: preview.value.templateVersionId, channel: 'email', text: `${preview.value.subject}\n\n${preview.value.text}`, sha256: preview.value.sha256 },
      cause: draft.origin === 'appeal_remedy' ? 'appeal_outcome' : draft.origin === 'result_revision' ? 'result_revision' : 'initial',
      supersedesDecisionId: app.status === 'decided' ? app.currentDecisionId : null, remedyId: draft.remedyId, actorFieldId: app.fieldId,
    });
    if (!issued.ok) return issued;
    return ok({ decisionId: issued.value.decisionId, decisionRecordRef: issued.value.decisionRecordRef });
  },
});
