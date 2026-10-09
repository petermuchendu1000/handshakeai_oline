/**
 * Shared steps of the review commands (16 §3.1–§3.3, §4.2).
 */
import { fail, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityReviewEscalated } from '@pantheons/contracts/quality';
import { assessmentById, policyById, type AssessmentRow, type PolicyRow } from '../infra/assessments';
import { issuesForReview, reviewById, type ReviewRow } from '../infra/reviews';
import { param, qfail, tid } from './common';
import { HOUSE_ISSUE_CATEGORIES } from './activate-review-policy';
import { decideReview } from '../infra/reviews';
import { setAssessmentStatus } from '../infra/assessments';
import type { Sql } from '../infra/sql';

export interface ReviewContext {
  review: ReviewRow;
  assessment: AssessmentRow;
  policy: PolicyRow | null;
}

/** Loads an open review the actor referees, with its assessment and policy (row lock on the review). */
export async function openReviewOfActor(ctx: CommandContext, w: DbTransaction, reviewId: string, kinds: readonly ReviewRow['reviewKind'][]): Promise<Result<ReviewContext>> {
  const review = await reviewById(w, reviewId, true);
  if (!review || review.refereePractitionerId !== ctx.actor.practitionerId) return qfail('notFound');
  if (review.status !== 'in_progress') return qfail('reviewNotOpen', { status: review.status });
  if (!kinds.includes(review.reviewKind)) return qfail('invalidDecision', { reviewKind: review.reviewKind });
  const assessment = await assessmentById(w, review.assessmentId, true);
  if (!assessment) return qfail('notFound');
  const policy = assessment.reviewPolicyId ? await policyById(w, assessment.reviewPolicyId) : null;
  return ok({ review, assessment, policy });
}

export function categoriesOf(policy: PolicyRow | null): { key: string; label: string }[] {
  return policy ? policy.issueCategories.map((c) => ({ key: c.key, label: c.label })) : [...HOUSE_ISSUE_CATEGORIES];
}

/** Challenge window length in days: the policy snapshot, else `C10.challenge_window_days` (fail closed). */
export async function challengeWindowDays(ctx: CommandContext, policy: PolicyRow | null): Promise<Result<number>> {
  if (policy) return ok(policy.challengeWindowDays);
  return param(ctx, 'C10.challenge_window_days');
}

export async function mustFixCount(w: DbTransaction, reviewId: string): Promise<{ total: number; open: number }> {
  const issues = await issuesForReview(w, reviewId);
  const mustFix = issues.filter((i) => i.severity === 'must_fix');
  return { total: mustFix.length, open: mustFix.filter((i) => ['draft', 'open', 'replied', 'addressed'].includes(i.status)).length };
}

/** Escalation (EscalateReview, or RequestRework at the cap): review decided `escalated`, assessment `escalated`. */
export async function escalate(ctx: CommandContext, sql: Sql, rc: ReviewContext, reason: string, to: 'second_referee' | 'standards_author'): Promise<Result<void>> {
  const decided = await decideReview(sql, rc.review.id, { decision: 'escalated', band: null, outcomeType: 'escalated', coverMessage: null, isExemplary: false, decidedAt: ctx.now, escalationReason: reason, escalatedTo: to });
  if (!decided) return qfail('invalidTransition');
  if (rc.review.reviewKind === 'standard') await setAssessmentStatus(sql, rc.assessment.id, ['in_review'], 'escalated');
  const e = await ctx.emit(QualityReviewEscalated, { review_id: tid('rev', rc.review.id), reason, escalated_to: to }, { aggregateId: rc.review.id, tenantId: rc.assessment.labOrgId, subjectPractitionerId: rc.assessment.authorPractitionerId });
  if (!e.ok) return e;
  return ok();
}

export const notImplementedUpstream = (name: string): Result<never> => fail({ code: 'QUALITY.DEPENDENCY_UNAVAILABLE', category: 'dependency', details: { query: name } });
