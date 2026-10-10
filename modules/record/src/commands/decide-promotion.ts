/**
 * record.DecidePromotion (19 §3.5, §4.8; C8, C10, C18; REC-10, REC-11): the assigned decider, a human (X6), who
 * satisfies the decider rule in the field or its parent, is not the applicant and is not conflicted. A promotion needs
 * every criterion met at decision time; a decline needs a reason per unmet or contested criterion with what would
 * meet it, and carries the appeal route (18 subject `level_change`). A breached clock needs the decider's
 * explanation. DR `LEVEL/promote` or `LEVEL/decline_promotion`; StopClock; on promotion the level changes.
 */
import { RecordPromotionDecided } from '@pantheons/contracts/record';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { declineCoversUnmet, declineReasonSchema, evaluateCriteria, LEVEL_RANK, satisfiesDeciderRule, type DeciderRule } from '../domain/levels';
import { staffCan } from '../infra/authz';
import { holderName } from '../infra/issue-code';
import { findApplication, findCriteria, findCurrentLevel, updateApplication } from '../infra/levels';
import { explainBreach, findClock, stopClock } from '../infra/platform';
import { putText } from '../infra/sql';
import { IamListDeclaredConflicts, StaffingListReferralLinks } from '../infra/upstream';
import { decide } from './_ops/decisions';
import { fieldTree } from './_ops/letters';
import { collectCriteriaValues, criteriaSummary, fieldLabelOf, parseCriteria, writeLevelChange } from './_ops/levels';
import { fail, isPractitioner, isStaffWith, typed } from './_support';

export const DecidePromotion = defineCommand({
  name: 'record.DecidePromotion',
  input: z.object({
    applicationId: z.uuid(),
    outcome: z.enum(['promoted', 'declined']),
    reasoning: z.string().trim().min(40).max(4000),
    declineReasons: z.array(declineReasonSchema).max(20).default([]),
    breachExplanation: z.object({ reasonCode: z.string().min(1).max(80), note: z.string().max(500).nullable().default(null) }).optional(),
    lockVersion: z.number().int().nonnegative(),
  }),
  output: z.object({ applicationId: z.uuid(), outcome: z.enum(['promoted', 'declined']), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'LEVEL',
  commitments: ['C8', 'C10', 'C18'],
  errors: ['RECORD.DECIDER_NOT_FIELD_QUALIFIED', 'RECORD.DECIDER_CONFLICTED', 'RECORD.DECLINE_REASONS_REQUIRED', 'RECORD.CRITERIA_NOT_MET', 'RECORD.BREACH_EXPLANATION_REQUIRED'],
  authorize: (actor) => isPractitioner(actor) || isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    const app = await findApplication(ctx.tx, input.applicationId);
    if (!app) return fail(RECORD_ERRORS.notFound);
    if (app.status !== 'under_review') return fail(RECORD_ERRORS.applicationAlreadyDecided);
    if (app.assigned_decider_user_id !== ctx.actor.userId) return fail(RECORD_ERRORS.deciderNotFieldQualified);
    if (app.practitioner_id === ctx.actor.practitionerId) return fail(RECORD_ERRORS.deciderConflicted);
    const criteriaRow = await findCriteria(ctx.tx, app.criteria_version_id);
    const criteria = criteriaRow ? parseCriteria(criteriaRow.criteria) : null;
    if (!criteriaRow || !criteria || !criteriaRow.decider_rule) return fail(RECORD_ERRORS.notApplicationLevel);

    // C10: the decider is qualified in the field (or its parent) under the version's rule.
    const tree = await fieldTree(ctx);
    let deciderFieldId: string | null = null;
    if (ctx.actor.kind === 'practitioner') {
      for (const f of [app.field_id, tree.parentOf.get(app.field_id) ?? null].filter((x): x is string => x !== null)) {
        const lvl = await findCurrentLevel(ctx.tx, ctx.actor.practitionerId as string, f);
        if (lvl && satisfiesDeciderRule(criteriaRow.decider_rule as DeciderRule, { userId: ctx.actor.userId as string, practitionerId: ctx.actor.practitionerId as string, fieldId: f, level: lvl.level_code, isStaffQaLead: false, openLoad: 0 }, app.field_id, tree.parentOf)) {
          deciderFieldId = f;
          break;
        }
      }
    } else if (criteriaRow.decider_rule !== 'panel_lead_in_field' && (await staffCan(ctx.tx, 'levels:decide', null, app.field_id))) {
      deciderFieldId = app.field_id;
    }
    if (deciderFieldId === null) return fail(RECORD_ERRORS.deciderNotFieldQualified);
    const referrals = await ctx.query(StaffingListReferralLinks, ctx.tx, { practitionerId: app.practitioner_id });
    const conflicts = await ctx.query(IamListDeclaredConflicts, ctx.tx, { userId: ctx.actor.userId as string });
    if (!referrals.ok || !conflicts.ok) return fail(RECORD_ERRORS.upstreamUnavailable);
    if (ctx.actor.practitionerId && referrals.value.pairs.some((r) => r.referrerPractitionerId === ctx.actor.practitionerId || r.inviteePractitionerId === ctx.actor.practitionerId)) return fail(RECORD_ERRORS.deciderConflicted);
    if (conflicts.value.some((c) => c.subjectPractitionerId === app.practitioner_id)) return fail(RECORD_ERRORS.deciderConflicted);

    const current = await findCurrentLevel(ctx.tx, app.practitioner_id, app.field_id);
    const { values, failed } = await collectCriteriaValues(ctx, app.practitioner_id, app.field_id, criteria, current?.since ?? null);
    if (failed.length > 0) return fail(RECORD_ERRORS.upstreamUnavailable);
    const evaluated = evaluateCriteria(criteria, values);
    if (input.outcome === 'promoted') {
      if (!evaluated.allMet) return fail(RECORD_ERRORS.criteriaNotMet);
      if (!current || LEVEL_RANK[app.target_level_code] !== current.level_rank + 1) return fail(RECORD_ERRORS.notNextLevel);
    } else if (!declineCoversUnmet(input.declineReasons, evaluated.results)) {
      return fail(RECORD_ERRORS.declineReasonsRequired);
    }
    const clock = app.sla_clock_id ? await findClock(ctx.tx, app.sla_clock_id) : null;
    const breached = clock !== null && (clock.breached_at !== null || clock.due_at < ctx.now);
    if (breached && clock?.breach_explained_at === null && !input.breachExplanation) return fail(RECORD_ERRORS.breachExplanationRequired);
    const onTime = !breached;
    const name = input.outcome === 'promoted' ? await holderName(ctx, app.practitioner_id) : null;
    const fieldLabel = input.outcome === 'promoted' ? await fieldLabelOf(ctx, app.field_id) : null;

    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: input.outcome === 'promoted' ? 'LEVEL/promote' : 'LEVEL/decline_promotion',
        reasonCode: input.outcome === 'promoted' ? 'LEVEL/criteria_met' : 'LEVEL/criteria_not_met',
        reasoning: input.reasoning,
        subject: { type: 'level_change', id: app.id },
        subjectPractitionerId: app.practitioner_id,
        actorFieldId: deciderFieldId,
        commitments: input.outcome === 'promoted' ? ['C10', 'C18'] : ['C8', 'C10', 'C18'],
        ...(input.outcome === 'declined' ? { reviewRoute: { type: 'appeal', slaCode: 'SLA-APPEAL' } } : {}),
        facts: { criteria_version_id: criteriaRow.id, on_time: onTime },
      });
      if (!dr.ok) return dr;
      if (clock && breached && clock.breach_explained_at === null && input.breachExplanation) {
        await explainBreach(w, clock.id, input.breachExplanation.reasonCode, input.breachExplanation.note, ctx.actor.kind, ctx.actor.userId, ctx.actor.correlationId);
      }
      if (clock && clock.status !== 'stopped') await stopClock(w, clock.id, 'decided', ctx.actor.kind, ctx.actor.userId, ctx.actor.correlationId);
      const reasons = [];
      for (const r of input.declineReasons) {
        reasons.push({ key: r.key, value: r.value, threshold: r.threshold, what_would_meet: r.what_would_meet, reason_text_sha256: await putText(w, 'promotion_reason', r.reason_text, app.practitioner_id) });
      }
      const decided = await updateApplication(w, app.id, ['under_review'], {
        status: 'decided',
        outcome: input.outcome,
        decidedDrId: toUuid(dr.value.decisionRecordId),
        ...(input.outcome === 'declined' ? { declineReasons: reasons } : {}),
      });
      if (!decided) return fail(RECORD_ERRORS.conflict);
      if (input.outcome === 'promoted' && current) {
        const a = await writeLevelChange(ctx, w, {
          practitionerId: app.practitioner_id,
          fieldId: app.field_id,
          from: current.level_code,
          to: app.target_level_code,
          direction: 'promotion',
          source: 'promotion_decision',
          criteriaVersionId: criteriaRow.id,
          applicationId: app.id,
          drId: toUuid(dr.value.decisionRecordId),
          authorisedByDrId: null,
          remedyId: null,
          criteriaSummary: criteriaSummary(evaluated.results),
          holderName: name,
          fieldLabel,
        });
        if (!a.ok) return a;
      }
      const emitted = await ctx.emit(
        RecordPromotionDecided,
        { application_id: typed.application(app.id), outcome: input.outcome, target_level: app.target_level_code, dr_id: typed.dr(dr.value.decisionRecordId), on_time: onTime },
        { aggregateId: app.id, subjectPractitionerId: app.practitioner_id, decisionRecordId: dr.value.decisionRecordId },
      );
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id, outcome: input.outcome, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});
