/**
 * Decision plumbing shared by DraftVettingDecision, DecideApplication, ApproveVettingDecision,
 * ConfirmCapacityWaitlist and RequestMoreInformation (12 §3.4, §4.4–§4.6). Everything runs in the command's
 * transaction; the issue path records the DR first and writes the decision with its ID (C8, VET-1).
 */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { VettingApplicationDecided } from '@pantheons/contracts/vetting';
import { addDays, utcDate } from '../domain/dates';
import { capacityAllowsAdmit, decisionAction, reviewRouteFor, type CapacityFacts, type IssuableOutcome, type Outcome } from '../domain/decision';
import { appendEvent, listSteps, updateApplication, type ApplicationRow } from '../infra/applications-repo';
import { currentResults, listAttempts, type ResultRow } from '../infra/attempts-repo';
import { insertDecision, updateDraft, type DraftRow } from '../infra/decisions-repo';
import { readClock, stopClock } from '../infra/kernel';
import { readJson, readNumber } from '../infra/parameters';
import { getBandSchemesByIds, getVersionsByIds } from '../infra/qualifications-repo';
import { messageForOutcome, renderS25, type S25Facts } from '../infra/s25';
import { putText } from '../infra/texts';
import { callUpstream, GetPanelCapacity } from '../infra/upstream';
import { z } from 'zod';
import { fieldLineage, fieldTaxonomy, vfail } from './support';

export interface ResultFacts {
  readonly result: ResultRow;
  readonly bandLabel: string | null;
  readonly thresholdLabel: string | null;
}

/** The current qualification result that bears on an application (its own attempts, latest first). */
export async function applicationResult(ctx: Pick<CommandContext, 'tx'>, app: ApplicationRow): Promise<ResultFacts | null> {
  const attempts = await listAttempts(ctx.tx, { applicationId: app.id });
  const steps = await listSteps(ctx.tx, [app.id]);
  const qualIds = steps.filter((s) => (s.kind === 'qualification' || s.kind === 'screening_conversation') && s.subjectId !== null).map((s) => s.subjectId as string);
  const more = qualIds.length > 0 ? (await listAttempts(ctx.tx, { practitionerId: app.practitionerId })).filter((a) => qualIds.includes(a.qualificationId)) : [];
  const ids = [...new Set([...attempts, ...more].map((a) => a.id))];
  if (ids.length === 0) return null;
  const results = await currentResults(ctx.tx, { attemptIds: ids });
  const result = results[0];
  if (!result) return null;
  const versions = await getVersionsByIds(ctx.tx, [result.qualificationVersionId]);
  const version = versions.get(result.qualificationVersionId);
  const schemes = version ? await getBandSchemesByIds(ctx.tx, [version.bandSchemeId]) : new Map();
  const bands = version ? (schemes.get(version.bandSchemeId)?.bands ?? []) : [];
  const label = (code: string) => bands.find((b: { code: string; practitioner_label: string }) => b.code === code)?.practitioner_label ?? null;
  return { result, bandLabel: label(result.bandCode), thresholdLabel: label(result.thresholdBandCode) };
}

/** Items still pending on our side or the applicant's that a decision would ignore (A-03 "Credential check pending"). */
export async function missingEvidence(ctx: Pick<CommandContext, 'tx'>, app: ApplicationRow): Promise<string[]> {
  const steps = await listSteps(ctx.tx, [app.id]);
  return steps.filter((s) => s.kind !== 'decision' && s.requirement !== 'optional' && (s.status === 'waiting_on_us' || s.status === 'in_progress')).map((s) => s.kind);
}

export async function panelCapacity(ctx: Pick<CommandContext, 'query' | 'tx'>, panelId: string): Promise<CapacityFacts | null> {
  const c = await callUpstream(ctx.query, ctx.tx, GetPanelCapacity, { panelId });
  return c.available ? { intakeStatus: c.value.intakeStatus, placesRemaining: c.value.placesRemaining, asOf: c.value.asOf } : null;
}

/** D-47 second review: a decline in a configured field (or its parent), or any T&S-flagged applicant (`ts_hold`). */
export async function secondReviewFields(ctx: Pick<CommandContext, 'getParameter' | 'now'>): Promise<string[] | null> {
  const v = await readJson(ctx, 'vetting.second_reviewer_decline_fields', z.array(z.string()));
  return v.ok ? v.value : null;
}

export async function fieldContext(ctx: Pick<CommandContext, 'query' | 'tx'>, fieldId: string): Promise<{ label: string | null; lineage: string[] | null }> {
  const tax = await fieldTaxonomy(ctx);
  return { label: tax?.get(fieldId)?.label ?? null, lineage: fieldLineage(tax, fieldId) };
}

/** The review deadline (C4 `response_window_days`, 18) and reapply date (`vetting.reapply_cooloff_days`, D-61). */
export async function reviewDates(ctx: Pick<CommandContext, 'getParameter' | 'now'>, outcome: Outcome): Promise<Result<{ reviewDeadlineOn: string | null; reapplyAvailableOn: string | null }>> {
  const today = utcDate(ctx.now);
  let reviewDeadlineOn: string | null = null;
  let reapplyAvailableOn: string | null = null;
  if (reviewRouteFor(outcome) === 'appeal') {
    const days = await readNumber(ctx, 'C4.response_window_days');
    if (!days.ok) return days;
    reviewDeadlineOn = addDays(today, days.value);
  }
  if (outcome === 'decline') {
    const days = await readNumber(ctx, 'vetting.reapply_cooloff_days');
    if (!days.ok) return days;
    reapplyAvailableOn = addDays(today, days.value);
  }
  return ok({ reviewDeadlineOn, reapplyAvailableOn });
}

/** The practitioner-visible preview (E-14/E-05 decision card and S-25 email) whose hash the draft stores (Ops §0.7). */
export async function renderPreview(
  ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>,
  app: ApplicationRow,
  d: { outcome: Outcome; reasonCode: string | null; reasoning: string | null; whatWouldChange: string | null; decidedByRoleLabel: string; requestedItem?: string | null },
  result: ResultFacts | null,
  targetLabel: string,
): Promise<Result<{ templateVersionId: string; channel: 'email'; subject: string; text: string; sha256: string }>> {
  const dates = await reviewDates(ctx, d.outcome);
  if (!dates.ok) return dates;
  const facts: S25Facts = {
    ref: app.ref,
    targetLabel,
    decidedByRoleLabel: d.decidedByRoleLabel,
    bandLabel: result?.bandLabel ?? null,
    thresholdLabel: result?.thresholdLabel ?? null,
    reasonLabel: d.reasonCode,
    reasoning: d.reasoning,
    whatWouldChange: d.whatWouldChange,
    reviewDeadlineOn: dates.value.reviewDeadlineOn,
    reapplyAvailableOn: dates.value.reapplyAvailableOn,
    requestedItem: d.requestedItem ?? null,
  };
  return ok(await renderS25(ctx, messageForOutcome(d.outcome), facts));
}

export interface IssueInput {
  readonly app: ApplicationRow;
  readonly draft: DraftRow | null;
  readonly outcome: IssuableOutcome;
  readonly reasonCode: string;
  readonly reasoning: string;
  readonly whatWouldChange: string | null;
  readonly result: ResultFacts | null;
  readonly capacity: CapacityFacts | null;
  readonly decidedBy: string;
  readonly decidedByRoleLabel: string;
  readonly secondApproverId: string | null;
  /** The DR's second approver as 18 sees it (the other person of a two-person decision). */
  readonly drSecondApproverUserId: string | null;
  readonly snapshot: { templateVersionId: string; channel: 'email'; text: string; sha256: string };
  readonly cause: 'initial' | 'appeal_outcome' | 'result_revision';
  readonly supersedesDecisionId: string | null;
  readonly remedyId: string | null;
  readonly proposedByRule?: string;
  readonly actorFieldId: string;
}

/**
 * Issues one decision (12 §3.4 `→ issued`): DR first (`APP/<outcome>`, practitioner snapshot = the preview, review
 * route), then texts by hash, the append-only decision row, the clock stop, the application and draft states, the
 * timeline and `vetting.application.decided`. C7 is re-checked here for every admit (VET-3).
 */
export async function issueDecision(ctx: CommandContext, i: IssueInput): Promise<Result<{ decisionId: string; decisionRecordId: string; decisionRecordRef: string }>> {
  if (i.outcome === 'admit' && !capacityAllowsAdmit(i.capacity)) return vfail('panelAtCapacity', { capacity: i.capacity });
  const dates = await reviewDates(ctx, i.outcome);
  if (!dates.ok) return dates;
  const route = reviewRouteFor(i.outcome);
  const dr = await ctx.recordDecision({
    action: decisionAction(i.outcome),
    reasonCode: i.reasonCode,
    reasoning: i.reasoning,
    subject: { type: 'application', id: i.app.id },
    subjectPractitionerId: i.app.practitionerId,
    commitments: i.outcome === 'admit' ? ['C7', 'C8'] : i.outcome === 'waitlist' ? ['C7', 'C8', 'C4'] : ['C8', 'C4'],
    snapshot: i.snapshot,
    ...(route === 'appeal' ? { reviewRoute: { type: 'appeal', slaCode: 'SLA-APPEAL' } } : {}),
    ...(i.drSecondApproverUserId ? { secondApproverUserId: i.drSecondApproverUserId } : {}),
    ...(i.proposedByRule ? { proposedByRule: i.proposedByRule } : {}),
    actorFieldId: i.actorFieldId,
    facts: { band_code: i.result?.result.bandCode ?? null, capacity: i.capacity ? `${i.capacity.intakeStatus}:${i.capacity.placesRemaining}` : null },
  });
  if (!dr.ok) return dr;
  return ctx.asWriter('vetting', async (w) => {
    const reasoningSha = await putText(w, 'decision_reasoning', i.reasoning, i.app.practitionerId);
    const changeSha = i.whatWouldChange ? await putText(w, 'what_would_change', i.whatWouldChange, i.app.practitionerId) : null;
    const decisionId = await insertDecision(w, {
      applicationId: i.app.id,
      practitionerId: i.app.practitionerId,
      fieldId: i.app.fieldId,
      outcome: i.outcome,
      reasonCode: i.reasonCode,
      reasoningSha256: reasoningSha,
      whatWouldChangeSha256: changeSha,
      bandCode: i.result?.result.bandCode ?? null,
      qualificationResultId: i.result?.result.id ?? null,
      capacitySnapshot: i.capacity ? { ...i.capacity } : null,
      decidedBy: i.decidedBy,
      decidedByRoleLabel: i.decidedByRoleLabel,
      secondApproverId: i.secondApproverId,
      decisionRecordId: dr.value.decisionRecordId,
      draftId: i.draft?.id ?? null,
      reviewRoute: route,
      reviewDeadlineOn: dates.value.reviewDeadlineOn,
      reapplyAvailableOn: dates.value.reapplyAvailableOn,
      cause: i.cause,
      remedyId: i.remedyId,
      supersedesDecisionId: i.supersedesDecisionId,
      issuedAt: ctx.now,
    });
    if (i.app.slaClockId !== null) {
      const clock = await readClock(w, i.app.slaClockId);
      if (clock && clock.status !== 'stopped') await stopClock(w, i.app.slaClockId, 'decided', ctx.actor);
    }
    await updateApplication(w, i.app.id, { status: 'decided', currentDecisionId: decisionId });
    if (i.draft) await updateDraft(w, i.draft.id, { status: 'issued', issuedDecisionId: decisionId, ...(i.secondApproverId ? { secondReviewerId: i.secondApproverId } : {}) });
    await appendEvent(w, { applicationId: i.app.id, kind: i.supersedesDecisionId ? 'decision_revised' : 'decision_issued', occurredAt: ctx.now, facts: { outcome: i.outcome, decision_record_ref: dr.value.ref } });
    const emitted = await ctx.emit(
      VettingApplicationDecided,
      {
        application_id: i.app.id, vetting_decision_id: decisionId, outcome: i.outcome, reason_code: i.reasonCode,
        ...(i.result ? { band_code: i.result.result.bandCode, qualification_result_id: i.result.result.id } : {}),
        panel_id: i.app.panelId, ...(i.app.engagementId ? { engagement_id: i.app.engagementId } : {}), field_id: i.app.fieldId, cause: i.cause,
        ...(i.supersedesDecisionId ? { supersedes_decision_id: i.supersedesDecisionId } : {}), ...(i.remedyId ? { remedy_id: i.remedyId } : {}),
        review_route: route, ...(dates.value.reviewDeadlineOn ? { review_deadline_on: dates.value.reviewDeadlineOn } : {}),
      },
      { aggregateId: i.app.id, subjectPractitionerId: i.app.practitionerId, decisionRecordId: dr.value.decisionRecordId },
    );
    if (!emitted.ok) return emitted;
    return ok({ decisionId, decisionRecordId: dr.value.decisionRecordId, decisionRecordRef: dr.value.ref });
  });
}

/** True when the field (or its parent) is a D-47 second-review field; unknown taxonomy or parameter fails closed. */
export function needsSecondReview(outcome: Outcome, lineage: string[] | null, fields: string[] | null, tsFlagged: boolean): boolean {
  if (tsFlagged) return true;
  if (outcome !== 'decline') return false;
  if (lineage === null || fields === null) return true;
  return lineage.some((s) => fields.includes(s));
}
