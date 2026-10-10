/**
 * `standing.PublishAppealDecision` (18 §3.3, §3.4, §4.5; A-25 → E-43, S-28.4). The assigned reviewer, still eligible,
 * publishes a complete decision. One transaction: E-43 snapshot (22 RenderPractitionerNotice), DR
 * `REVIEW/decide_appeal` (reverses the original DR when overturned, supersedes it when partly upheld; route
 * `further_review`), decision and findings published verbatim (the decision's reasoning hash is the DR's, STD-8),
 * remedies by outcome (§4.5; X4), in-module effects (lift, narrow, finalise restrictions, each with its own DR),
 * account review decided (or revised at level 2), SLA-APPEAL stopped (breach explained when late), Standing events and
 * status, `standing.appeal.decided` and `standing.account_review.decided`. Publishing is irreversible.
 */
import { RenderPractitionerNotice } from '@pantheons/contracts/comms';
import { StandingAccountReviewDecided, StandingAppealDecided } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok, toUuid } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { automaticRemedies, decisionChecklist, isInModuleRemedy, mergeRemedies, reviewOutcomeFor, reviewReasonCodeFor, type Outcome, type RemedyPlan } from '../domain/appeals';
import { STANDING_ERRORS } from '../domain/errors';
import { createCaseKernel } from '../infra/case-kernel';
import { withKernelCall } from '../infra/kernel-sql';
import {
  accountReview, appeal, appendStandingEvent, decisionOf, explainBreach, findingsOf, insertRemedy, publishDecision, publishFinding,
  recomputeStatus, restrictionsOfReview, reviewReasons, reviseReviewOutcome, setAppealStatus, setReviewStatus, stopClock, storeText,
} from '../infra/case-repo';
import { citationsOf } from '../infra/decision-repo';
import { staffCan } from '../infra/staff-repo';
import { decisionRecordFacts } from '../infra/subject-repo';
import { isSignedIn } from './authorize';
import { excludedUsers } from './conflict-facts';
import { apl, arv, dcr, locale, NIL_UUID, outcomeRoute, rmd, subjectKey, uuidOf } from './shared';

const extraRemedy = z.object({
  effectType: z.enum(['compensate_late_release', 'restore_access', 'restore_level', 'restore_record_entry', 'remove_review_from_record', 'reconsider_application', 'reinstate_application', 'restore_engagement_access', 'level_change']),
  targetModule: z.enum(['pay', 'record', 'quality', 'vetting', 'staffing', 'iam']),
  targetRefType: z.string().regex(/^[a-z_]{1,40}$/),
  targetRefId: z.uuid(),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

export const PublishAppealDecision = defineCommand({
  name: 'standing.PublishAppealDecision',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({
    appealId: z.string().min(1),
    lockVersion: z.number().int().min(0),
    breachExplanation: z.string().max(2000).optional(),
    narrowedScope: z.enum(['engagement', 'new_briefs', 'referee']).optional(),
    /** Two-person rule for narrowing or finalising a restriction (Ops §0.5): the second approver. */
    secondApproverUserId: z.uuid().optional(),
    /** A 25 fraud-finding DR covering the held lines (17 may then forfeit only them, R-097). */
    fraudFindingDrId: z.string().optional(),
    extraRemedies: z.array(extraRemedy).max(10).default([]),
    idempotencyKey: z.uuid(),
  }),
  output: z.object({ appealId: z.string(), decisionRecordId: z.string(), ref: z.string(), outcome: z.enum(['upheld', 'partly_upheld', 'overturned']), remedies: z.number().int() }),
  errors: ['STANDING.DECISION_INCOMPLETE', 'STANDING.BANNED_WORDS', 'STANDING.REMEDY_SET_INCONSISTENT', 'STANDING.ACTOR_EXCLUDED_BY_CONFLICT', 'STANDING.BREACH_EXPLANATION_REQUIRED', 'STANDING.CONFLICT'],
  authorize: (actor) => isSignedIn(actor) && (hasStaffRole(actor, 'appeals_reviewer') || hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a) return fail(STANDING_ERRORS.notFound);
    if (a.status !== 'assigned' || a.assigned_reviewer_user_id !== ctx.actor.userId) return fail({ code: 'STANDING.NOT_ASSIGNED_REVIEWER', category: 'forbidden' });
    if (!(await staffCan(ctx.tx, 'appeals:decide', null, a.requires_field_qualification ? a.field_id : null))) return fail(a.requires_field_qualification ? STANDING_ERRORS.fieldQualificationRequired : { code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    // Still eligible (18 §3.3): exclusions only grow, and a new one since assignment stops the publish (§4.5 failure paths).
    if ((await excludedUsers(ctx, a.id, a.account_review_id)).includes(ctx.actor.userId as string)) return fail(STANDING_ERRORS.actorExcludedByConflict);
    const d = await decisionOf(ctx.tx, a.id);
    if (!d || d.status !== 'draft') return fail(d?.status === 'published' ? STANDING_ERRORS.decisionAlreadyPublished : STANDING_ERRORS.decisionIncomplete);
    if (d.lock_version !== input.lockVersion) return fail({ ...STANDING_ERRORS.conflict, details: { reason: 'decision_lock_version' } });
    const review = a.account_review_id ? await accountReview(ctx.tx, a.account_review_id) : null;
    const reasons = review ? await reviewReasons(ctx.tx, review.id) : [];
    const findings = await findingsOf(ctx.tx, d.id);
    const nextSteps = d.next_steps_sha256 ? (await sqlOf(ctx.tx)<{ body: string }[]>`select body from standing.decision_record_texts where text_sha256 = ${d.next_steps_sha256}`)[0]?.body ?? null : null;
    const checklist = decisionChecklist({
      outcome: d.outcome as Outcome | null, grounds: d.grounds as 'merits' | 'process' | null, reasoning: d.reasoning_text, nextSteps,
      findings: findings.map((f) => ({ position: f.position, finding: f.finding as 'upheld' | 'not_upheld', reasoning: f.reasoning_text })),
      reasonPositions: reasons.length > 0 ? reasons.map((r) => r.position) : [1],
    }, 40);
    if (checklist) return fail({ ...checklist.error, ...(checklist.details ? { details: checklist.details } : {}) });
    const outcome = d.outcome as Outcome;
    const late = Date.parse(ctx.now) > Date.parse(a.decision_due_at);
    if (late && !input.breachExplanation?.trim()) return fail(STANDING_ERRORS.breachExplanationRequired);
    const original = await decisionRecordFacts(ctx.tx, a.original_dr_id);
    if (!original) return fail(STANDING_ERRORS.notFound);
    const fraudDrId = input.fraudFindingDrId ? uuidOf(input.fraudFindingDrId) : null;
    if (input.fraudFindingDrId) {
      const fraud = fraudDrId ? await decisionRecordFacts(ctx.tx, fraudDrId) : null;
      if (!fraud || fraud.action !== 'FRAUD/find' || fraud.subject_practitioner_id !== a.practitioner_id) return fail({ ...STANDING_ERRORS.remedySetInconsistent, details: { reason: 'fraud_finding_dr' } });
    }

    // The E-43 rendering the practitioner sees, from 22's published template (D-10; AP8: same facts as the page).
    const rendered = await ctx.query(RenderPractitionerNotice, ctx.tx, {
      typeKey: 'standing.review_outcome', locale: ctx.actor.locale, timeZone: ctx.actor.timeZone,
      facts: { appeal_ref: a.ref, outcome, decided_on: ctx.now.slice(0, 10), reasoning: d.reasoning_text ?? '' },
    });
    if (!rendered.ok) return fail({ code: 'STANDING.SNAPSHOT_UNAVAILABLE', category: 'dependency', details: { cause: rendered.error.code } });

    const active = review ? (await restrictionsOfReview(ctx.tx, review.id)).filter((r) => r.status === 'active') : [];
    const notUpheldAffecting = reasons.filter((r) => r.affects_record && findings.some((f) => f.position === r.position && f.finding === 'not_upheld')).map((r) => r.id);
    const auto = automaticRemedies({
      outcome, subjectType: a.subject_type as never, subjectId: a.subject_id, activeRestrictions: active, linkedHoldIds: review?.linked_hold_ids ?? [],
      fraudFindingCoversHolds: fraudDrId !== null, notUpheldReasonsAffectingRecord: notUpheldAffecting, narrowedScope: input.narrowedScope ?? null,
    });
    const plans: RemedyPlan[] = mergeRemedies(auto, input.extraRemedies.map((r) => ({ direction: r.effectType === 'level_change' ? 'confirmed_effect' : 'remedy', effectType: r.effectType, targetModule: r.targetModule, targetRefType: r.targetRefType, targetRefId: r.targetRefId, params: r.params })));
    const needsApprover = plans.some((p) => p.effectType === 'narrow_restriction' || p.effectType === 'finalise_restriction');
    if (needsApprover && !input.secondApproverUserId) return fail(STANDING_ERRORS.secondApproverRequired);

    const dr = await ctx.recordDecision({
      action: 'REVIEW/decide_appeal', reasonCode: reviewReasonCodeFor(outcome), reasoning: d.reasoning_text as string,
      subject: { type: original.subject_type, id: original.subject_id }, subjectPractitionerId: a.practitioner_id, case: { type: 'appeal', id: a.id },
      commitments: ['C4', 'C5'], snapshot: { templateVersionId: rendered.value.templateVersionId, channel: 'page', text: rendered.value.textBody, sha256: rendered.value.bodySha256 },
      ...(a.review_level === 1 ? { reviewRoute: { type: 'further_review', slaCode: 'SLA-APPEAL' } } : {}),
      ...(outcome !== 'upheld' ? { reversesDrId: a.original_dr_id, reversalKind: outcome === 'overturned' ? 'reverse' : 'supersede' } : {}),
      facts: { outcome, grounds: d.grounds, review_level: a.review_level, late, fraud_finding_dr_id: fraudDrId },
      commandExecutionId: input.idempotencyKey,
    });
    if (!dr.ok) return dr;
    const drUuid = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('standing', async (w) => {
      const loc = locale(ctx);
      const drRow = await sqlOf(w)<{ reasoning_sha256: string }[]>`select reasoning_sha256::text as reasoning_sha256 from standing.decision_records where id = ${drUuid}`;
      for (const f of findings) await publishFinding(w, f.id, f.reasoning_text?.trim() ? await storeText(w, 'finding_reasoning', f.reasoning_text, loc, a.practitioner_id) : null);
      const published = await publishDecision(w, { appealId: a.id, lockVersion: input.lockVersion, outcome, grounds: d.grounds as string, reasoningSha256: (drRow[0] as { reasoning_sha256: string }).reasoning_sha256, nextStepsSha256: d.next_steps_sha256, decidedBy: ctx.actor.userId as string, drId: drUuid });
      if (!published) return fail(STANDING_ERRORS.conflict);

      // Remedies; the in-module ones run now, each with its own DR authorised by this decision.
      const kernel = createCaseKernel({ tx: w, actor: ctx.actor, module: 'standing', parameters: { getParameter: ctx.getParameter }, now: () => ctx.now });
      const liftSnapshot = { templateVersionId: rendered.value.templateVersionId, channel: 'page' as const, text: rendered.value.textBody, sha256: rendered.value.bodySha256 };
      const emitted: { remedy_id: string; direction: string; effect_type: string; target: { type: string | null; id: string | null }; amount: null; params: Record<string, unknown> }[] = [];
      for (const [i, p] of plans.entries()) {
        let status = 'ordered';
        if (isInModuleRemedy(p.effectType) && p.targetRefId) {
          const target = active.find((r) => r.id === p.targetRefId);
          if (!target) continue;
          if (p.effectType === 'lift_restriction') {
            // RESTRICT/lift notifies the practitioner (S-28.5); its snapshot is the same E-43 outcome the page shows.
            const lifted = await kernel.liftRestriction({ restrictionId: target.id, liftReason: 'decision', reasonCode: target.reason_code, reasoning: `Lifted by the published review decision ${dr.value.ref}.`, authorisedByDrId: drUuid, snapshot: liftSnapshot, commandExecutionId: await uuidFor(w, `${input.idempotencyKey}:lift:${i}`) });
            if (!lifted.ok) return lifted;
          } else {
            const evidence = (await citationsOf(w, 'decision_record', target.imposed_dr_id)).map((c) => ({ evidenceItemId: c.evidence_item_id, visible: c.is_practitioner_visible, ...(c.redaction_reason_code ? { redactionReasonCode: c.redaction_reason_code } : {}) }));
            const imposed = await kernel.imposeRestriction({
              accountReviewId: target.account_review_id, scope: (p.params?.['scope'] as 'engagement' | 'new_briefs' | 'referee' | undefined) ?? (target.scope as 'engagement'),
              ...(target.engagement_id ? { engagementId: target.engagement_id } : {}), kind: 'final', reviewOn: target.review_on, reasonCode: target.reason_code,
              reasoning: `${p.effectType === 'narrow_restriction' ? 'Narrowed' : 'Made final'} by the published review decision ${dr.value.ref}.`,
              evidence, secondApproverUserId: input.secondApproverUserId, supersedesId: target.id, authorisedByDrId: drUuid,
              commandExecutionId: await uuidFor(w, `${input.idempotencyKey}:impose:${i}`),
            });
            if (!imposed.ok) return imposed;
          }
          status = 'fulfilled';
        }
        const remedyId = await insertRemedy(w, { decisionId: published, direction: p.direction, effectType: p.effectType, targetModule: p.targetModule, targetRefType: p.targetRefType, targetRefId: p.targetRefId, amountMinor: null, currency: null, params: p.params ?? {}, dueOn: null, status });
        emitted.push({ remedy_id: rmd(remedyId), direction: p.direction, effect_type: p.effectType, target: { type: p.targetRefType, id: p.targetRefId }, amount: null, params: p.params ?? {} });
      }

      await setAppealStatus(w, a.id, ['assigned'], 'decided');
      await stopClock(w, a.sla_clock_id, 'decided', 'staff', ctx.actor.userId, ctx.actor.correlationId);
      if (late && input.breachExplanation) {
        const explained = await withKernelCall(w, 'standing', () => explainBreach(w, a.sla_clock_id, input.breachExplanation as string, ctx.actor.userId, ctx.actor.correlationId));
        if (!explained.ok && explained.error.code !== 'PLATFORM.NOT_BREACHED') return explained;
      }
      if (review) {
        if (a.review_level === 1) await setReviewStatus(w, review.id, ['in_review'], 'decided', { outcome: reviewOutcomeFor(outcome), outcomeDrId: drUuid });
        else await reviseReviewOutcome(w, review.id, reviewOutcomeFor(outcome), drUuid);
      }
      await appendStandingEvent(w, { practitionerId: a.practitioner_id, eventType: 'appeal_decided', subjectType: 'appeal', subjectId: a.id, drId: drUuid, linkRoute: outcomeRoute(subjectKey({ accountReviewId: a.account_review_id, originalDrId: a.original_dr_id })), outcomeCode: outcome, facts: { review_level: a.review_level, grounds: d.grounds } });
      if (review) await appendStandingEvent(w, { practitionerId: a.practitioner_id, eventType: 'account_review_decided', subjectType: 'account_review', subjectId: review.id, drId: drUuid, linkRoute: outcomeRoute(subjectKey({ accountReviewId: a.account_review_id, originalDrId: a.original_dr_id })), outcomeCode: reviewOutcomeFor(outcome), sourceEventId: null });
      await recomputeStatus(w, a.practitioner_id);
      const e1 = await ctx.emit(StandingAppealDecided, {
        appeal_id: apl(a.id), subject: { type: a.subject_type, id: a.subject_id }, outcome, grounds: d.grounds, dr_id: dcr(drUuid), original_dr_id: dcr(a.original_dr_id),
        fraud_finding_dr_id: fraudDrId ? dcr(fraudDrId) : NIL_UUID, remedies: emitted,
      }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
      if (!e1.ok) return e1;
      if (review) {
        const e2 = await ctx.emit(StandingAccountReviewDecided, { account_review_id: arv(review.id), outcome: reviewOutcomeFor(outcome), appeal_id: apl(a.id), dr_id: dcr(drUuid), revises_dr_id: a.review_level === 2 && review.outcome_dr_id ? dcr(review.outcome_dr_id) : NIL_UUID }, { aggregateId: review.id, subjectPractitionerId: a.practitioner_id });
        if (!e2.ok) return e2;
      }
      return ok({ appealId: apl(a.id), decisionRecordId: dr.value.decisionRecordId, ref: dr.value.ref, outcome, remedies: emitted.length });
    });
  },
});

async function uuidFor(tx: Parameters<typeof sqlOf>[0], name: string): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select app.uuid_v5('standing.publish_appeal_decision', ${name}) as id`;
  return (rows[0] as { id: string }).id;
}
