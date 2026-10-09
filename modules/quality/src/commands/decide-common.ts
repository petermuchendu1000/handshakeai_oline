/**
 * The approve and rework decisions (16 §3.1, §4.2 step 5): drafts become visible, the challenge window opens
 * (C10: every decisive review is challengeable), the Referee's decision is an observation, events are emitted.
 */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { QualityReviewApproved, QualityReviewReworkRequested, QualitySubmissionAccepted } from '@pantheons/contracts/quality';
import type { BriefType } from '../domain/agreement';
import { outcomeType } from '../domain/review';
import { markFinalObservations, setAssessmentStatus, upsertObservations } from '../infra/assessments';
import { decideReview, issuesForReview, openDraftIssues } from '../infra/reviews';
import type { Sql } from '../infra/sql';
import { addDays, qfail, tid } from './common';
import { project } from './projection';
import { challengeWindowDays, type ReviewContext } from './review-common';

async function decisionObservation(ctx: CommandContext, sql: Sql, rc: ReviewContext, decision: 'approve' | 'rework'): Promise<void> {
  const a = rc.assessment;
  await upsertObservations(sql, project({
    labOrgId: a.labOrgId, projectId: rc.policy?.projectId ?? null, engagementId: a.engagementId, itemId: a.itemId, briefType: a.briefType as BriefType,
    purpose: a.purpose, standardVersionId: a.standardVersionId, fieldId: a.fieldId, raterPractitionerId: rc.review.refereePractitionerId,
    raterRole: rc.review.reviewKind === 'double_blind' ? 'double_blind_referee' : 'referee', sourceType: 'review', sourceId: rc.review.id,
    revisionNo: null, isIndependent: rc.review.reviewKind === 'double_blind' || (rc.review.blindFirst && rc.review.ownVerdictRecordedAt !== null), observedAt: ctx.now,
  }, { decision }));
}

export async function approve(ctx: CommandContext, sql: Sql, rc: ReviewContext, band: string, isExemplary: boolean): Promise<Result<{ reviewId: string; assessmentStatus: string; windowClosesAt: string }>> {
  const days = await challengeWindowDays(ctx, rc.policy);
  if (!days.ok) return days;
  const windowClosesAt = addDays(ctx.now, days.value);
  const issues = await issuesForReview(sql as never, rc.review.id);
  const hasNotes = issues.some((i) => i.severity === 'note');
  await openDraftIssues(sql, rc.review.id);
  const from = rc.review.reviewKind === 'escalation' ? ['escalated'] : ['in_review'];
  const via = rc.review.reviewKind === 'escalation' ? 'escalation_approval' : 'referee_approval';
  if (!(await setAssessmentStatus(sql, rc.assessment.id, from, 'accepted', { acceptedVia: via, decidedAt: ctx.now, challengeWindowClosesAt: windowClosesAt }))) return qfail('invalidTransition');
  if (!(await decideReview(sql, rc.review.id, { decision: 'approved', band, outcomeType: outcomeType('approved', hasNotes), coverMessage: null, isExemplary, decidedAt: ctx.now }))) return qfail('invalidTransition');
  await markFinalObservations(sql, rc.assessment.submissionId);
  await decisionObservation(ctx, sql, rc, 'approve');
  const a = rc.assessment;
  const meta = { aggregateId: rc.review.id, tenantId: a.labOrgId, subjectPractitionerId: a.authorPractitionerId };
  const e1 = await ctx.emit(QualityReviewApproved, { review_id: tid('rev', rc.review.id), submission_id: tid('sub', a.submissionId), band, is_exemplary: isExemplary, purpose: a.purpose }, meta);
  if (!e1.ok) return e1;
  const e2 = await ctx.emit(QualitySubmissionAccepted, { assessment_id: tid('sba', a.id), submission_id: tid('sub', a.submissionId), brief_id: tid('brf', a.briefId), item_id: tid('itm', a.itemId), engagement_id: tid('eng', a.engagementId), accepted_via: via, purpose: a.purpose }, { ...meta, aggregateId: a.id });
  if (!e2.ok) return e2;
  return ok({ reviewId: rc.review.id, assessmentStatus: 'accepted', windowClosesAt });
}

export async function rework(ctx: CommandContext, sql: Sql, rc: ReviewContext, band: string, coverMessage: string, mustFix: number): Promise<Result<{ reviewId: string; assessmentStatus: string; windowClosesAt: string }>> {
  const days = await challengeWindowDays(ctx, rc.policy);
  if (!days.ok) return days;
  const windowClosesAt = addDays(ctx.now, days.value);
  await openDraftIssues(sql, rc.review.id);
  const from = rc.review.reviewKind === 'escalation' ? ['escalated'] : ['in_review'];
  if (!(await setAssessmentStatus(sql, rc.assessment.id, from, 'rework_requested', { challengeWindowClosesAt: windowClosesAt }))) return qfail('invalidTransition');
  if (!(await decideReview(sql, rc.review.id, { decision: 'rework_requested', band, outcomeType: outcomeType('rework_requested', false), coverMessage, isExemplary: false, decidedAt: ctx.now }))) return qfail('invalidTransition');
  await decisionObservation(ctx, sql, rc, 'rework');
  const a = rc.assessment;
  const e = await ctx.emit(QualityReviewReworkRequested, { review_id: tid('rev', rc.review.id), submission_id: tid('sub', a.submissionId), brief_id: tid('brf', a.briefId), must_fix_count: mustFix, rework_round: a.reworkRound }, { aggregateId: rc.review.id, tenantId: a.labOrgId, subjectPractitionerId: a.authorPractitionerId });
  if (!e.ok) return e;
  return ok({ reviewId: rc.review.id, assessmentStatus: 'rework_requested', windowClosesAt });
}

export { decisionObservation };
