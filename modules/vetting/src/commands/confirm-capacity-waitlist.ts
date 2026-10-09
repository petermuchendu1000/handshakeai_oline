/**
 * vetting.ConfirmCapacityWaitlist (12 §5.1, §4.5; A-02; C7, C8). A field-qualified reviewer confirms the reviewed
 * list of capacity-rule drafts: one decision and one DR `APP/waitlist` per applicant, each in its own savepoint so a
 * failure on one item is reported and the others commit. Excluded drafts are discarded.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getApplication } from '../infra/applications-repo';
import { getDraft, updateDraft } from '../infra/decisions-repo';
import { readNumber } from '../infra/parameters';
import { applicationResult, fieldContext, issueDecision, panelCapacity, renderPreview } from './decision-service';
import { conflictCheck, errorsOf, inSavepoint, isStaffWith, roleLabel, staffCan, vfail } from './support';

export const ConfirmCapacityWaitlist = defineCommand({
  name: 'vetting.ConfirmCapacityWaitlist',
  input: z.object({ draftIds: z.array(z.uuid()).min(1).max(500), excludeDraftIds: z.array(z.uuid()).max(500).default([]), confirmationTextHash: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ confirmed: z.array(z.object({ draftId: z.uuid(), decisionId: z.uuid(), decisionRecordRef: z.string() })), failed: z.array(z.object({ draftId: z.uuid(), code: z.string() })), discarded: z.number().int() }),
  consequential: true,
  reasonFamily: 'APP',
  errors: errorsOf('bulkLimitExceeded', 'deciderNotFieldQualified', 'actorExcludedByConflict', 'invalidState'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer']),
  handler: async (ctx, input) => {
    const max = await readNumber(ctx, 'vetting.bulk_confirm_max');
    if (!max.ok) return max;
    if (input.draftIds.length > max.value) return vfail('bulkLimitExceeded', { max: max.value });
    const confirmed: { draftId: string; decisionId: string; decisionRecordRef: string }[] = [];
    const failed: { draftId: string; code: string }[] = [];
    for (const draftId of input.draftIds) {
      const r = await inSavepoint(ctx, async () => {
        const draft = await getDraft(ctx.tx, draftId, true);
        if (!draft || draft.origin !== 'capacity_rule' || draft.status !== 'drafting') return vfail('invalidState', { draftId });
        const app = await getApplication(ctx.tx, draft.applicationId, { forUpdate: true });
        if (!app || app.status !== 'under_review') return vfail('invalidState', { draftId });
        if (!(await staffCan(ctx, 'applications:decide', app.fieldId))) return vfail('deciderNotFieldQualified');
        const conflict = await conflictCheck(ctx, app.id, app.practitionerId);
        if (!conflict.ok) return conflict;
        if (conflict.value.excluded) return vfail('actorExcludedByConflict');
        const result = await applicationResult(ctx, app);
        const field = await fieldContext(ctx, app.fieldId);
        const label = roleLabel(ctx.actor, field.label);
        const preview = await renderPreview(ctx, app, { outcome: 'waitlist', reasonCode: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange, decidedByRoleLabel: label }, result, field.label ?? app.ref);
        if (!preview.ok) return preview;
        // A human adopts the rule draft (VET-12): the reviewer becomes its preparer.
        await ctx.asWriter('vetting', (w) => updateDraft(w, draft.id, { preparedBy: ctx.actor.userId, previewSnapshotSha256: preview.value.sha256, bandCode: result?.result.bandCode ?? null }));
        return issueDecision(ctx, {
          app, draft: { ...draft, preparedBy: ctx.actor.userId }, outcome: 'waitlist', reasonCode: draft.reasonCode ?? 'APP/panel_at_capacity', reasoning: draft.reasoning ?? '', whatWouldChange: draft.whatWouldChange,
          result, capacity: await panelCapacity(ctx, app.panelId), decidedBy: ctx.actor.userId as string, decidedByRoleLabel: label, secondApproverId: null, drSecondApproverUserId: null,
          snapshot: { templateVersionId: preview.value.templateVersionId, channel: 'email', text: `${preview.value.subject}\n\n${preview.value.text}`, sha256: preview.value.sha256 },
          cause: 'initial', supersedesDecisionId: null, remedyId: null, actorFieldId: app.fieldId, ...(draft.ruleVersion ? { proposedByRule: draft.ruleVersion } : {}),
        });
      });
      if (r.ok) confirmed.push({ draftId, decisionId: r.value.decisionId, decisionRecordRef: r.value.decisionRecordRef });
      else failed.push({ draftId, code: r.error.code });
    }
    let discarded = 0;
    for (const draftId of input.excludeDraftIds) {
      const d = await getDraft(ctx.tx, draftId, true);
      if (d && d.origin === 'capacity_rule' && d.status === 'drafting') {
        await ctx.asWriter('vetting', (w) => updateDraft(w, d.id, { status: 'discarded' }));
        discarded += 1;
      }
    }
    if (confirmed.length === 0) return vfail('invalidState', { failed });
    await ctx.asWriter('vetting', () => ctx.recordAudit({ action: 'edit', objectType: 'capacity_waitlist_confirmation', objectId: null, details: { confirmed: confirmed.length, failed: failed.length, discarded, confirmation_text_sha256: input.confirmationTextHash } }));
    return ok({ confirmed, failed, discarded });
  },
});
