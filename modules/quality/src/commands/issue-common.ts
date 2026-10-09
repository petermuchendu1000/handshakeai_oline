/**
 * Shared checks for issue commands (16 §3.3): clause in the pinned version (C3), category in the policy list,
 * must-fix comments of ≥ 15 words, tone lint, and who may act on an issue.
 */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { MUST_FIX_MIN_WORDS, toneLint, wordCount } from '../domain/review';
import { assessmentById, type AssessmentRow } from '../infra/assessments';
import { challengesWhere } from '../infra/challenges';
import { issueById, reviewById, type IssueRow, type ReviewRow } from '../infra/reviews';
import { callUpstream, LabsGetStandardVersion } from '../infra/upstream';
import { qfail } from './common';

export async function validateIssueContent(
  ctx: CommandContext,
  p: { standardVersionId: string; clauseId: string; categoryKey: string; categories: readonly { key: string }[]; severity: string; comment: string },
): Promise<Result<void>> {
  if (!p.categories.some((c) => c.key === p.categoryKey)) return qfail('unknownCategory', { categoryKey: p.categoryKey });
  if (p.severity === 'must_fix' && wordCount(p.comment) < MUST_FIX_MIN_WORDS) return qfail('commentTooShort', { minWords: MUST_FIX_MIN_WORDS });
  const findings = toneLint(p.comment);
  if (findings.length > 0) return qfail('toneLint', { matches: findings.map((f) => f.match).slice(0, 5) });
  const version = await callUpstream(ctx.query, ctx.tx, LabsGetStandardVersion, { standardVersionId: p.standardVersionId });
  if (!version.ok) return version;
  if (!version.value.clauses.some((c) => c.clauseId === p.clauseId)) return qfail('clauseNotInPinnedVersion');
  return ok();
}

export interface IssueContext {
  issue: IssueRow;
  review: ReviewRow;
  assessment: AssessmentRow;
  role: 'author' | 'referee' | 'second_referee';
}

/** Loads an issue and the actor's role on it (author of a decided decisive review, its Referee, or the assigned second Referee). */
export async function issueForActor(ctx: CommandContext, w: DbTransaction, issueId: string): Promise<Result<IssueContext>> {
  const issue = await issueById(w, issueId);
  if (!issue || issue.deletedAt !== null) return qfail('notFound');
  const review = await reviewById(w, issue.reviewId);
  if (!review) return qfail('notFound');
  const assessment = await assessmentById(w, review.assessmentId);
  if (!assessment) return qfail('notFound');
  const me = ctx.actor.practitionerId;
  if (me && review.refereePractitionerId === me) return ok({ issue, review, assessment, role: 'referee' });
  if (me && review.authorPractitionerId === me && review.isDecisive && review.status === 'decided' && issue.status !== 'draft') return ok({ issue, review, assessment, role: 'author' });
  if (me) {
    const assigned = await challengesWhere(w, 'review_id = $1 and second_referee_practitioner_id = $2 and status = $3', [review.id, me, 'assigned']);
    if (assigned.length > 0 && issue.status !== 'draft') return ok({ issue, review, assessment, role: 'second_referee' });
  }
  return qfail('notFound');
}
