/**
 * vetting.RequestMoreInformation (12 §5.1, §4.6; A-03). One named item per request. Writes a `need_info` decision
 * with DR `APP/request_info`, pauses `SLA-APP-DECIDE` (reason `waiting_for_applicant`) under its own `CLOCK/pause`
 * DR, supersedes open drafts and emits `vetting.application.information_requested`. Never auto-declines.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingApplicationInformationRequested } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { addDays, utcDate } from '../domain/dates';
import { reasonCodeAllowed } from '../domain/decision';
import { InformationRequestV1 } from '../domain/schemas';
import { appendEvent, getApplication, updateApplication } from '../infra/applications-repo';
import { insertDecision, insertDraft, supersedeOpenDrafts, updateDraft } from '../infra/decisions-repo';
import { pauseClock } from '../infra/kernel';
import { applicationClock } from './checklist';
import { readNumber } from '../infra/parameters';
import { putText } from '../infra/texts';
import { applicationResult, fieldContext, renderPreview } from './decision-service';
import { conflictCheck, errorsOf, isStaffWith, roleLabel, staffCan, vfail } from './support';

export const RequestMoreInformation = defineCommand({
  name: 'vetting.RequestMoreInformation',
  input: z.object({
    applicationId: z.uuid(),
    reasonCode: z.string().regex(/^APP\/[a-z0-9_]+$/),
    requestedItem: InformationRequestV1,
    reasoning: z.string().trim().min(1).max(5000),
    idempotencyKey: z.string().min(8).max(100),
    /** More than one item is refused (VETTING.ONE_ITEM_PER_REQUEST); the form sends one. */
    additionalItems: z.array(InformationRequestV1).max(0, { message: 'one item per request' }).optional(),
  }),
  output: z.object({ decisionId: z.uuid(), respondBy: z.string() }),
  consequential: true,
  reasonFamily: 'APP',
  errors: errorsOf('oneItemPerRequest', 'deciderNotFieldQualified', 'actorExcludedByConflict', 'invalidState', 'notFound', 'reasonRequired'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId, { forUpdate: true });
    if (!app) return vfail('notFound');
    if (app.status !== 'under_review') return vfail('invalidState', { status: app.status });
    if (!reasonCodeAllowed('need_info', input.reasonCode)) return vfail('reasonRequired');
    if (!(await staffCan(ctx, 'applications:decide', app.fieldId))) return vfail('deciderNotFieldQualified');
    const conflict = await conflictCheck(ctx, app.id, app.practitionerId);
    if (!conflict.ok) return conflict;
    if (conflict.value.excluded) return vfail('actorExcludedByConflict');
    const days = await readNumber(ctx, 'vetting.information_response_days');
    if (!days.ok) return days;
    const respondBy = addDays(utcDate(ctx.now), days.value);
    const field = await fieldContext(ctx, app.fieldId);
    const label = roleLabel(ctx.actor, field.label);
    const result = await applicationResult(ctx, app);
    const preview = await renderPreview(ctx, app, { outcome: 'need_info', reasonCode: input.reasonCode, reasoning: input.reasoning, whatWouldChange: null, decidedByRoleLabel: label, requestedItem: input.requestedItem.label }, result, field.label ?? app.ref);
    if (!preview.ok) return preview;

    const dr = await ctx.recordDecision({
      action: 'APP/request_info', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'application', id: app.id }, subjectPractitionerId: app.practitionerId,
      commitments: ['C8'], snapshot: { templateVersionId: preview.value.templateVersionId, channel: 'email', text: `${preview.value.subject}\n\n${preview.value.text}`, sha256: preview.value.sha256 }, actorFieldId: app.fieldId,
    });
    if (!dr.ok) return dr;
    let pauseDr: string | null = null;
    if (app.slaClockId !== null && !app.isOverdue && (await applicationClock(ctx.tx, app)).state === 'running') {
      const pause = await ctx.recordDecision({ action: 'CLOCK/application_pause', reasonCode: 'CLOCK/waiting_for_applicant', reasoning: `Waiting for the applicant to provide: ${input.requestedItem.label}.`, subject: { type: 'application', id: app.id }, subjectPractitionerId: app.practitionerId, commitments: ['C8'] });
      if (!pause.ok) return pause;
      pauseDr = pause.value.decisionRecordId;
    }
    return ctx.asWriter('vetting', async (w) => {
      if (pauseDr !== null) await pauseClock(w, app.slaClockId as string, 'waiting_for_applicant', pauseDr, ctx.actor);
      await supersedeOpenDrafts(w, app.id);
      // The request is kept as a superseded draft row so E-05 and A-03 can show the named item ([decided in build]:
      // `vetting_decisions` stores reasoning by hash only, and the item needs its own label).
      const draftId = await insertDraft(w, {
        applicationId: app.id, origin: 'reviewer', ruleVersion: null, remedyId: null, outcome: 'need_info', reasonCode: input.reasonCode, reasoning: input.reasoning,
        whatWouldChange: null, bandCode: result?.result.bandCode ?? null, qualificationResultId: result?.result.id ?? null, requestedItems: input.requestedItem,
        requiresSecondReview: false, preparedBy: ctx.actor.userId, previewSnapshotSha256: preview.value.sha256, capacitySnapshot: null,
      });
      const reasoningSha = await putText(w, 'decision_reasoning', input.reasoning, app.practitionerId);
      // The named item doubles as "what would change this" so the owner reads it through my_decisions_v (D-40 view).
      const itemSha = await putText(w, 'what_would_change', input.requestedItem.label, app.practitionerId);
      const decisionId = await insertDecision(w, {
        applicationId: app.id, practitionerId: app.practitionerId, fieldId: app.fieldId, outcome: 'need_info', reasonCode: input.reasonCode, reasoningSha256: reasoningSha,
        whatWouldChangeSha256: itemSha, bandCode: result?.result.bandCode ?? null, qualificationResultId: result?.result.id ?? null, capacitySnapshot: null,
        decidedBy: ctx.actor.userId as string, decidedByRoleLabel: label, secondApproverId: null, decisionRecordId: dr.value.decisionRecordId, draftId,
        reviewRoute: 'none', reviewDeadlineOn: null, reapplyAvailableOn: null, cause: 'initial', remedyId: null, supersedesDecisionId: null, issuedAt: ctx.now,
      });
      await updateDraft(w, draftId, { status: 'issued', issuedDecisionId: decisionId });
      await updateApplication(w, app.id, { status: 'information_requested' });
      await appendEvent(w, { applicationId: app.id, kind: 'information_requested', occurredAt: ctx.now, facts: { item_kind: input.requestedItem.item_kind, respond_by: respondBy, ...(pauseDr ? { pause_decision_record_id: pauseDr } : {}) } });
      const emitted = await ctx.emit(VettingApplicationInformationRequested, { application_id: app.id, vetting_decision_id: decisionId, item_kind: input.requestedItem.item_kind, respond_by: respondBy }, { aggregateId: app.id, subjectPractitionerId: app.practitionerId, decisionRecordId: dr.value.decisionRecordId });
      if (!emitted.ok) return emitted;
      return ok({ decisionId, respondBy });
    });
  },
});
