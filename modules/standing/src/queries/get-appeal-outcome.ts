import { GetAppealOutcome } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, ok, parseTypedId } from '@pantheons/kernel';
import { appealSubjectForDr } from '../domain/appeals';
import { reviewTimeline } from '../domain/timeline';
import { accountReview, appealsOfSubject, restrictionsOfReview } from '../infra/case-repo';
import { ownDecisionRecord } from '../infra/subject-repo';
import { readNumber } from '../infra/parameters';
import { decisionView } from './views';

/** `GetAppealOutcome` (18 §5.2; E-43): published decisions only, newest level first; reasoning verbatim (STD-8). */
export const getAppealOutcome = defineQuery(GetAppealOutcome, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const audience = ctx.actor.kind === 'practitioner' ? 'practitioner' : 'staff';
    const typed = parseTypedId(input.subjectKey);
    if (!typed || (typed.prefix !== 'arv' && typed.prefix !== 'dcr')) return ok(null);
    let subjectType: string;
    let subjectId: string;
    let subjectRef: string | null = null;
    let review = null;
    if (typed.prefix === 'arv') {
      review = await accountReview(ctx.tx, typed.uuid);
      if (!review) return ok(null);
      subjectType = 'account_review';
      subjectId = review.id;
      subjectRef = review.ref;
    } else {
      const dr = await ownDecisionRecord(ctx.tx, typed.uuid);
      const mapped = dr ? appealSubjectForDr(dr.subject_type) : null;
      if (!dr || !mapped) return ok(null);
      subjectType = mapped;
      subjectId = dr.subject_id;
    }
    const appeals = (await appealsOfSubject(ctx.tx, subjectType, subjectId)).filter((a) => a.status === 'decided').sort((a, b) => b.review_level - a.review_level);
    const decisions = (await Promise.all(appeals.map((a) => decisionView(ctx.tx, audience, a)))).filter((d) => d !== null);
    if (decisions.length === 0) return ok(null);
    const levelsMax = await readNumber(ctx, 'C4.appeal_levels_max');
    const top = appeals[0];
    const furtherReviewAvailable = top !== undefined && levelsMax.ok && top.review_level < levelsMax.value + 1;
    const restrictions = review ? (await restrictionsOfReview(ctx.tx, review.id)).map((r) => ({ scope: r.scope, kind: r.kind, status: r.status })) : [];
    return ok({
      subjectKey: formatTypedId(typed.prefix, typed.uuid), subjectRef, decisions, restrictions, furtherReviewAvailable,
      timeline: review ? reviewTimeline({ openedAt: review.opened_at, respondByAt: review.respond_by_at, decisionPromisedOn: review.decision_promised_on, status: review.status, decidedAt: review.decided_at, appealSubmitted: true }) : [],
    });
  },
});
