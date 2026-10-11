/**
 * vetting.ApplyAppealOutcome (12 §5.1, §4.7; C4, C7). System, on `standing.appeal.decided` with a remedy aimed at a
 * vetting decision. `reinstate_application` writes a superseding decision (admit, or a front-of-line waitlist when 14
 * reports no place) whose decider and Decision Record are the appeal's (no DR of its own); `reconsider_application`
 * opens a draft for a different reviewer and a new `SLA-APP-DECIDE` clock. The remedy id is copied into the event so
 * 18 marks it fulfilled.
 */
import { defineCommand, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { VettingApplicationDecided } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { capacityAllowsAdmit } from '../domain/decision';
import type { getApplication} from '../infra/applications-repo';
import { appendEvent, updateApplication } from '../infra/applications-repo';
import { getDecision, insertDecision, insertDraft, openDraftFor } from '../infra/decisions-repo';
import { clockDefinition, startClock } from '../infra/kernel';
import { readNumberWithVersion } from '../infra/parameters';
import { putText } from '../infra/texts';
import { callUpstream, GetDecisionRecord } from '../infra/upstream';
import { applicationResult, panelCapacity, reviewDates } from './decision-service';
import { errorsOf, isSystemFor, vfail, lockApplication } from './support';

const remedy = z.object({ remedyId: z.uuid(), effectType: z.string(), targetType: z.string(), targetId: z.uuid() });

export const ApplyAppealOutcome = defineCommand({
  name: 'vetting.ApplyAppealOutcome',
  input: z.object({ appealId: z.uuid(), outcome: z.string(), drId: z.uuid(), remedies: z.array(remedy).max(20) }),
  output: z.object({ applied: z.array(z.object({ remedyId: z.uuid(), effect: z.string(), decisionId: z.uuid().nullable(), draftId: z.uuid().nullable() })) }),
  consequential: false,
  errors: errorsOf('remedyTargetUnknown', 'dependencyUnavailable'),
  authorize: (actor) => isSystemFor(actor, ['vetting.on_appeal_decided']),
  handler: async (ctx, input) => {
    const applied: { remedyId: string; effect: string; decisionId: string | null; draftId: string | null }[] = [];
    for (const r of input.remedies) {
      if (r.effectType !== 'reinstate_application' && r.effectType !== 'reconsider_application') continue;
      const original = r.targetType === 'application' ? null : await getDecision(ctx.tx, r.targetId);
      const app = await lockApplication(ctx, original?.applicationId ?? r.targetId);
      if (!app || app.status !== 'decided') return vfail('remedyTargetUnknown', { remedyId: r.remedyId });
      const outcome = r.effectType === 'reinstate_application' ? await reinstate(ctx, app, input.drId, r.remedyId) : await reconsider(ctx, app, r.remedyId);
      if (!outcome.ok) return outcome;
      applied.push({ remedyId: r.remedyId, effect: r.effectType, ...outcome.value });
    }
    return ok({ applied });
  },
});

async function reinstate(ctx: CommandContext, app: NonNullable<Awaited<ReturnType<typeof getApplication>>>, drId: string, remedyId: string): Promise<Result<{ decisionId: string | null; draftId: string | null }>> {
  // 18's input key is `decisionRecord` (id or `DR-…` ref) and its answer is nullable. 18's DR card carries no
  // actor user id by design (D-40), and `vetting_decisions.decided_by` needs one: fail closed and name the gap.
  const dr = await callUpstream(ctx.query, ctx.tx, GetDecisionRecord, { decisionRecord: drId });
  if (!dr.available || dr.value === null) return vfail('dependencyUnavailable', { query: 'standing.GetDecisionRecord' });
  const decidedBy = dr.value.actorUserId ?? null;
  if (decidedBy === null) return vfail('dependencyUnavailable', { query: 'standing.GetDecisionRecord', reason: 'no_actor_user_id' });
  const card = dr.value;
  const capacity = await panelCapacity(ctx, app.panelId);
  // C7 still applies: no place → a front-of-line waitlist place, stated in the appeal outcome (12 §4.7 item 2).
  const outcome = capacityAllowsAdmit(capacity) ? 'admit' : 'waitlist';
  const dates = await reviewDates(ctx, outcome);
  if (!dates.ok) return dates;
  const result = await applicationResult(ctx, app);
  return ctx.asWriter('vetting', async (w) => {
    const reasoning = outcome === 'admit'
      ? `Admitted after an independent review of your appeal (${card.ref}).`
      : `Your appeal was upheld (${card.ref}). The panel has no open place for current forecast work, so you are first in line for the next opening.`;
    const reasoningSha = await putText(w, 'decision_reasoning', reasoning, app.practitionerId);
    const changeSha = outcome === 'waitlist' ? await putText(w, 'what_would_change', 'The panel reopens to new members when there is forecast work.', app.practitionerId) : null;
    const decisionId = await insertDecision(w, {
      applicationId: app.id, practitionerId: app.practitionerId, fieldId: app.fieldId, outcome,
      // [decided in build] reinstatements carry the appeal's own code; no DR is recorded here (the appeal DR is the source).
      reasonCode: outcome === 'admit' ? 'APP/appeal_reinstated' : 'APP/panel_at_capacity', reasoningSha256: reasoningSha, whatWouldChangeSha256: changeSha,
      bandCode: result?.result.bandCode ?? null, qualificationResultId: result?.result.id ?? null, capacitySnapshot: capacity ? { ...capacity } : outcome === 'admit' ? {} : null,
      decidedBy, decidedByRoleLabel: 'Appeals reviewer', secondApproverId: null, decisionRecordId: drId, draftId: null,
      reviewRoute: outcome === 'waitlist' ? 'appeal' : 'none', reviewDeadlineOn: dates.value.reviewDeadlineOn, reapplyAvailableOn: null, cause: 'appeal_outcome', remedyId,
      supersedesDecisionId: app.currentDecisionId, issuedAt: ctx.now,
    });
    await updateApplication(w, app.id, { currentDecisionId: decisionId });
    await appendEvent(w, { applicationId: app.id, kind: 'decision_revised', occurredAt: ctx.now, facts: { outcome, cause: 'appeal_outcome' } });
    const emitted = await ctx.emit(
      VettingApplicationDecided,
      {
        application_id: app.id, vetting_decision_id: decisionId, outcome, reason_code: outcome === 'admit' ? 'APP/appeal_reinstated' : 'APP/panel_at_capacity',
        ...(result ? { band_code: result.result.bandCode, qualification_result_id: result.result.id } : {}), panel_id: app.panelId, ...(app.engagementId ? { engagement_id: app.engagementId } : {}),
        field_id: app.fieldId, cause: 'appeal_outcome', ...(app.currentDecisionId ? { supersedes_decision_id: app.currentDecisionId } : {}), remedy_id: remedyId,
        review_route: outcome === 'waitlist' ? 'appeal' : 'none', ...(dates.value.reviewDeadlineOn ? { review_deadline_on: dates.value.reviewDeadlineOn } : {}),
      },
      { aggregateId: app.id, subjectPractitionerId: app.practitionerId, decisionRecordId: drId },
    );
    if (!emitted.ok) return emitted;
    return ok({ decisionId, draftId: null });
  });
}

async function reconsider(ctx: CommandContext, app: NonNullable<Awaited<ReturnType<typeof getApplication>>>, remedyId: string): Promise<Result<{ decisionId: string | null; draftId: string | null }>> {
  if (await openDraftFor(ctx.tx, app.id)) return ok({ decisionId: null, draftId: null });
  const result = await applicationResult(ctx, app);
  const def = await clockDefinition(ctx.tx, 'SLA-APP-DECIDE');
  return ctx.asWriter('vetting', async (w) => {
    const draftId = await insertDraft(w, {
      applicationId: app.id, origin: 'appeal_remedy', ruleVersion: null, remedyId, outcome: 'admit', reasonCode: null, reasoning: null, whatWouldChange: null,
      bandCode: result?.result.bandCode ?? null, qualificationResultId: result?.result.id ?? null, requestedItems: null, requiresSecondReview: false, preparedBy: null,
      previewSnapshotSha256: null, capacitySnapshot: null,
    });
    // A new decision clock for the reconsideration (12 §5.1); the original decider is excluded by 18's conflict rules.
    if (def !== null) {
      const target = await readNumberWithVersion(ctx, def.targetParameterKey);
      if (target.ok) {
        const started = await startClock(w, { clockCode: 'SLA-APP-DECIDE', subjectType: 'application', subjectId: app.id, targetValue: target.value.value, parameterVersionRef: target.value.ref, practitionerId: app.practitionerId, actor: ctx.actor });
        await updateApplication(w, app.id, { slaClockId: started.clockId, decisionDueOn: started.dueAt.slice(0, 10), isOverdue: false });
      }
    }
    return ok({ decisionId: null, draftId });
  });
}
