/**
 * The conflict facts other modules own (18 §4.4 step 1): reporting lines and declared conflicts from 10. Read through
 * their queries; unavailable → `dependency` (fail closed: no assignment, 18 §5.1 ComputeConflictExclusions).
 */
import { fail, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { exclusionsOf } from '../infra/case-repo';
import { decisionRecordFacts } from '../infra/subject-repo';
import { GetReportingLine, ListDeclaredConflicts } from '../queries/upstream';

export type Fact = { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string };

/**
 * The subject's declared conflicts (10 `ListDeclaredConflicts`) as exclusion facts. Unavailable is a dependency
 * failure, never an empty set: a case is not assigned on the assumption that nobody declared a conflict.
 */
export async function declaredConflictFacts(ctx: CommandContext, practitionerId: string): Promise<Result<Fact[]>> {
  const declared = await ctx.query(ListDeclaredConflicts, ctx.tx, { practitionerId });
  if (!declared.ok) return fail({ code: 'STANDING.CONFLICT_FACTS_UNAVAILABLE', category: 'dependency', details: { query: 'iam.ListDeclaredConflicts', cause: declared.error.code } });
  return ok(declared.value.map((d) => ({ userId: d.userId, rule: 'declared_conflict' })));
}

export async function upstreamFacts(ctx: CommandContext, args: { practitionerId: string; originalDrId: string; reviewerUserId: string }): Promise<Result<Fact[]>> {
  const declaredFacts = await declaredConflictFacts(ctx, args.practitionerId);
  if (!declaredFacts.ok) return declaredFacts;
  const facts: Fact[] = [...declaredFacts.value];
  // The candidate reviewer may not report to whoever made or approved the decision under review.
  const dr = await decisionRecordFacts(ctx.tx, args.originalDrId);
  const deciders = [dr?.actor_user_id, dr?.second_approver_user_id].filter((u): u is string => typeof u === 'string');
  if (deciders.length > 0) {
    const line = await ctx.query(GetReportingLine, ctx.tx, { userId: args.reviewerUserId });
    if (!line.ok) return fail({ code: 'STANDING.CONFLICT_FACTS_UNAVAILABLE', category: 'dependency', details: { query: 'iam.GetReportingLine', cause: line.error.code } });
    if (line.value.managerUserIds.some((m) => deciders.includes(m))) facts.push({ userId: args.reviewerUserId, rule: 'reports_to_original_decider', sourceRefType: 'decision_record', sourceRefId: args.originalDrId });
  }
  return ok(facts);
}

/** The effective exclusion set of an appeal and its account review (union, 18 §4.4 step 2). */
export async function excludedUsers(ctx: CommandContext, appealId: string, accountReviewId: string | null): Promise<string[]> {
  const a = await exclusionsOf(ctx.tx, 'appeal', appealId);
  const r = accountReviewId ? await exclusionsOf(ctx.tx, 'account_review', accountReviewId) : [];
  return [...new Set([...a, ...r].map((x) => x.excluded_user_id))];
}
