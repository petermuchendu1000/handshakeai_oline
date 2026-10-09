/** The re-review relation (16 §3.3): the actor has an open review on the next revision of the issue's submission chain. */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { issueById, openReviewsOfReferee, reviewById, type IssueRow, type ReviewRow } from '../infra/reviews';
import { q } from '../infra/sql';
import { qfail } from './common';

export async function reReviewIssue(ctx: CommandContext, w: DbTransaction, issueId: string): Promise<Result<{ issue: IssueRow; current: ReviewRow }>> {
  const issue = await issueById(w, issueId);
  if (!issue || issue.status !== 'addressed') return qfail('invalidTransition');
  const original = await reviewById(w, issue.reviewId);
  if (!original) return qfail('notFound');
  const mine = await openReviewsOfReferee(w, ctx.actor.practitionerId as string);
  for (const r of mine) {
    const rows = await q(w)<{ ok: boolean }[]>`select exists (select 1 from quality.submission_assessments a where a.id = ${r.assessmentId} and a.previous_assessment_id = ${original.assessmentId}) as ok`;
    if (rows[0]?.ok) return ok({ issue, current: r });
  }
  return qfail('notFound');
}
