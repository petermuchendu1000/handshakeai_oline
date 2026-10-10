/**
 * Review-side queries (16 §5.2): the Referee workspace (W-05), Referee queue (E-45), the author's Review record
 * (E-26) and one decided review in detail (E-27). The author is a pseudonym and level; the author's verdict is
 * withheld until the Referee's own verdict when blind-first; a second Referee never sees the original Referee.
 */
import { defineQuery, fail, ok, type QueryContext } from '@pantheons/kernel';
import { QUALITY_ERRORS } from '../domain/errors';
import { GetRefereeQueue, GetReviewDetail, GetReviewRecord, GetReviewWorkspace } from '@pantheons/contracts/quality';
import { BANDS, periodBand, type Band } from '../domain/review';
import { wilson } from '../domain/stats/proportion';
import { assessmentById } from '../infra/assessments';
import { challengeForReview, pointsOf } from '../infra/challenges';
import { issuesForReview, messagesForIssues, recentOutcomesForAuthor, reviewById, reviewsForAssessment, type IssueRow } from '../infra/reviews';
import { ProfileGetPseudonyms, tryUpstream } from '../infra/upstream';
import { GetLevel as RecordGetLevel } from '@pantheons/contracts/record';
import { iso, q } from '../infra/sql';
import { isoReq, isPract, isStaff, labelOf } from './common';

/**
 * The author's pseudonym and level for a Referee-facing view (C15, X10): the code from 11's `GetPseudonyms` in the
 * audience scope of the reading tenant (a lab engagement, else the Referee network), and the level from 19's
 * `GetLevel`. Either may be absent; the view then shows no pseudonym or no level rather than a name.
 */
async function pseudonym(ctx: QueryContext, labOrgId: string | null, practitionerId: string): Promise<{ pseudonym: string | null; level: string | null }> {
  const rows = await tryUpstream(ctx.query, ctx.tx, ProfileGetPseudonyms, {
    audienceType: labOrgId === null ? 'referee_network' : 'lab_org',
    scopeId: labOrgId,
    practitionerIds: [practitionerId],
  });
  const code = rows?.find((r) => r.practitionerId === practitionerId)?.code ?? null;
  const level = await tryUpstream(ctx.query, ctx.tx, RecordGetLevel, { practitionerId });
  return { pseudonym: code, level: level?.headline?.levelCode ?? null };
}

function issueViews(issues: readonly IssueRow[], messages: Awaited<ReturnType<typeof messagesForIssues>>) {
  return issues.map((i) => ({
    issueId: i.id,
    issueNo: i.issueNo,
    anchorKind: i.anchorKind,
    anchor: i.anchor,
    categoryKey: i.categoryKey,
    clauseId: i.clauseId,
    severity: i.severity,
    comment: i.comment,
    suggestedCorrection: i.suggestedCorrection,
    status: i.status,
    withdrawnReason: i.withdrawnReason,
    carriedFromIssueId: i.carriedFromIssueId,
    messages: messages
      .filter((m) => m.issueId === i.id)
      .map((m) => ({ messageId: m.id, authorKind: m.authorKind as 'referee' | 'author' | 'second_referee' | 'qa_staff' | 'system', messageKind: m.messageKind, body: m.body, editsMessageId: m.editsMessageId, recordedAt: m.recordedAt })),
  }));
}

export const getReviewWorkspace = defineQuery(GetReviewWorkspace, {
  authorize: (a) => isPract(a) || isStaff(a),
  handler: async (ctx, input) => {
    const review = await reviewById(ctx.tx, input.reviewId);
    if (!review) return fail(QUALITY_ERRORS.notFound);
    const isReviewer = isPract(ctx.actor) && review.refereePractitionerId === ctx.actor.practitionerId;
    if (!isReviewer && !isStaff(ctx.actor)) return fail(QUALITY_ERRORS.notFound);
    const a = await assessmentById(ctx.tx, review.assessmentId);
    if (!a) return fail(QUALITY_ERRORS.notFound);
    const issues = await issuesForReview(ctx.tx, review.id);
    const messages = await messagesForIssues(ctx.tx, issues.map((i) => i.id));
    const authorVerdictVisible = !review.blindFirst || review.ownVerdictRecordedAt !== null || review.status !== 'in_progress';
    const author = await pseudonym(ctx, a.labOrgId, a.authorPractitionerId);
    const outcomes = await recentOutcomesForAuthor(ctx.tx, a.authorPractitionerId, a.engagementId, 5);
    const policy = a.reviewPolicyId ? await q(ctx.tx)<{ issue_categories: { key: string; label: string }[]; rework_round_cap: number }[]>`select issue_categories, rework_round_cap from quality.review_policies where id = ${a.reviewPolicyId}` : [];
    const ch = review.challengeId ? await challengeForReview(ctx.tx, review.id) : null;
    const points = ch ? await pointsOf(ctx.tx, ch.id) : [];
    return ok({
      reviewId: review.id,
      assessmentId: review.assessmentId,
      submissionId: review.submissionId,
      itemId: review.itemId,
      reviewKind: review.reviewKind,
      status: review.status,
      decision: review.decision,
      band: review.band as Band | null,
      blindFirst: review.blindFirst,
      ownVerdictRecorded: review.ownVerdictRecordedAt !== null,
      authorVerdictVisible,
      standardVersionId: review.standardVersionId,
      fieldId: review.fieldId,
      briefType: a.briefType as 'pairwise' | 'ranked' | 'rubric_grade' | 'rubric_author' | 'reference_response' | 'code',
      reworkRound: review.reworkRound,
      reworkRoundCap: policy[0]?.rework_round_cap ?? null,
      reservedUntil: review.reservedUntil,
      authorPseudonym: author.pseudonym,
      authorRecentOutcomes: outcomes,
      issueCategories: policy[0]?.issue_categories?.map((c) => ({ key: c.key, label: c.label })) ?? [],
      issues: issueViews(issues, messages),
      challenge: ch ? { challengeId: ch.id, ref: ch.ref, statement: ch.statement, points: points.map((p) => ({ pointId: p.id, pointKind: p.pointKind, issueId: p.issueId, criterionKey: p.criterionKey })) } : null,
    });
  },
});

export const getRefereeQueue = defineQuery(GetRefereeQueue, {
  authorize: isPract,
  handler: async (ctx) => {
    const me = ctx.actor.practitionerId as string;
    const quals = await q(ctx.tx)<{ id: string; field_id: string; status: string; level_source: string; last_calibrated_at: string | null }[]>`
      select id, field_id, status, level_source, last_calibrated_at from quality.referee_qualifications where practitioner_id = ${me} and status in ('active', 'calibration_required') order by created_at`;
    const assignments = await q(ctx.tx)<{ engagement_id: string | null; field_id: string; project_id: string }[]>`
      select engagement_id, field_id, project_id from quality.referee_assignments where practitioner_id = ${me} and status = 'active'`;
    const queues = assignments.length === 0 ? [] : await q(ctx.tx)<{ engagementId: string | null; fieldId: string; standardVersionId: string; waiting: number; oldestAt: string }[]>`
      select a.engagement_id as "engagementId", a.field_id as "fieldId", a.standard_version_id as "standardVersionId", count(*)::int as waiting, min(a.created_at) as "oldestAt"
        from quality.submission_assessments a
       where a.status = 'awaiting_review' and a.is_sampled and a.field_id = any(${assignments.map((x) => x.field_id)})
         and a.engagement_id = any(${assignments.map((x) => x.engagement_id).filter((x): x is string => x !== null)})
       group by a.engagement_id, a.field_id, a.standard_version_id order by min(a.created_at)`;
    const openReviews = await q(ctx.tx)<{ reviewId: string; reviewKind: string; reservedUntil: string | null; startedAt: string }[]>`
      select id as "reviewId", review_kind as "reviewKind", reserved_until as "reservedUntil", started_at as "startedAt" from quality.reviews where referee_practitioner_id = ${me} and status = 'in_progress' order by reserved_until nulls last`;
    const challengeAssignments = await q(ctx.tx)<{ challengeId: string; ref: string; status: string; dueAt: string | null }[]>`
      select c.id as "challengeId", c.ref, c.status, (select cl.due_at from platform.sla_clocks cl where cl.id = c.sla_clock_id) as "dueAt"
        from quality.challenges c where c.second_referee_practitioner_id = ${me} and c.status in ('assigned', 'submitted') order by c.assigned_at`;
    const rec = await q(ctx.tx)<{ decided: number; challenges: number; reversed: number }[]>`
      select count(*) filter (where d.id is not null)::int as decided,
             count(distinct c.id)::int as challenges,
             count(*) filter (where d.outcome is not null and d.outcome <> 'upheld')::int as reversed
        from quality.reviews r left join quality.challenges c on c.review_id = r.id
             left join quality.challenge_decisions d on d.challenge_id = c.id
       where r.referee_practitioner_id = ${me} and r.decided_at >= now() - interval '90 days'`;
    const r0 = rec[0] ?? { decided: 0, challenges: 0, reversed: 0 };
    const rev = r0.challenges > 0 ? wilson(r0.reversed, r0.challenges) : null;
    const revPoint = r0.challenges > 0 ? r0.reversed / r0.challenges : 0;
    const calibration = await q(ctx.tx)<{ roundId: string; status: string; purpose: string }[]>`
      select id as "roundId", status, purpose from quality.calibration_rounds where practitioner_id = ${me} and status in ('issued', 'in_progress') order by created_at desc`;
    const recent = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from quality.reviews where referee_practitioner_id = ${me} and is_decisive and started_at >= now() - interval '24 hours'`;
    return ok({
      qualifications: quals.map((qr) => ({ qualificationId: qr.id, fieldId: qr.field_id, status: qr.status, levelSource: qr.level_source, lastCalibratedAt: iso(qr.last_calibrated_at) })),
      queues: queues.map((qr) => ({ ...qr, oldestAt: isoReq(qr.oldestAt) })),
      openReviews: openReviews.map((o) => ({ ...o, reservedUntil: iso(o.reservedUntil), startedAt: isoReq(o.startedAt) })),
      challengeAssignments: challengeAssignments.map((c) => ({ ...c, dueAt: iso(c.dueAt) })),
      record: { decided90d: r0.decided, challenges90d: r0.challenges, reversed90d: r0.reversed, reversalRate: rev ? { value: revPoint, low: rev.low, high: rev.high } : null },
      upcomingCalibration: calibration,
      reviewsLast24h: recent[0]?.n ?? 0,
    });
  },
});

export const getReviewRecord = defineQuery(GetReviewRecord, {
  authorize: isPract,
  handler: async (ctx, input) => {
    const me = ctx.actor.practitionerId as string;
    const minReviews = await (async () => {
      const r = await ctx.getParameter<unknown>('quality.review_record_min_reviews', ctx.now);
      return r.ok && typeof r.value.value === 'number' ? r.value.value : 5;
    })();
    const start = input.periodStart ?? null;
    const end = input.periodEnd ?? null;
    const reviews = await q(ctx.tx)<{ reviewId: string; decidedAt: string; outcomeType: string | null; band: string | null; itemId: string; engagementId: string | null; challengeStatus: string | null }[]>`
      select r.id as "reviewId", r.decided_at as "decidedAt", r.outcome_type as "outcomeType", r.band, r.item_id as "itemId", a.engagement_id as "engagementId",
             (select c.status from quality.challenges c where c.review_id = r.id order by c.created_at desc limit 1) as "challengeStatus"
        from quality.reviews r join quality.submission_assessments a on a.id = r.assessment_id
       where r.referee_practitioner_id = ${me} and r.is_decisive and r.status = 'decided'
         and (${start}::timestamptz is null or r.decided_at >= ${start}::timestamptz) and (${end}::timestamptz is null or r.decided_at <= ${end}::timestamptz)
       order by r.decided_at desc limit 500`;
    const bands = reviews.map((r) => r.band).filter((b): b is Band => b !== null && (BANDS as readonly string[]).includes(b));
    const distribution: Record<string, number> = {};
    for (const b of BANDS) distribution[b] = bands.filter((x) => x === b).length;
    const briefs = new Set(reviews.map((r) => r.itemId)).size;
    const clauses = await q(ctx.tx)<{ clauseId: string; count: number }[]>`
      select i.clause_id as "clauseId", count(*)::int as count from quality.review_issues i join quality.reviews r on r.id = i.review_id
       where r.referee_practitioner_id = ${me} and i.deleted_at is null group by i.clause_id order by count desc limit 10`;
    const weeklyRows = await q(ctx.tx)<{ week: string; n: number; bands: string[] }[]>`
      select to_char(date_trunc('week', r.decided_at), 'IYYY-"W"IW') as week, count(*)::int as n, array_remove(array_agg(r.band), null) as bands
        from quality.reviews r where r.referee_practitioner_id = ${me} and r.is_decisive and r.status = 'decided'
       group by 1 order by 1 desc limit 26`;
    const challenges = await q(ctx.tx)<{ submitted: number; decided: number; revised: number; overturned: number }[]>`
      select count(*)::int as submitted,
             count(*) filter (where d.id is not null)::int as decided,
             count(*) filter (where d.outcome = 'revised')::int as revised,
             count(*) filter (where d.outcome = 'overturned')::int as overturned
        from quality.challenges c join quality.reviews r on r.id = c.review_id left join quality.challenge_decisions d on d.challenge_id = c.id
       where r.referee_practitioner_id = ${me}`;
    return ok({
      band: periodBand(bands, minReviews),
      minReviewsForBand: minReviews,
      basis: { reviews: reviews.length, briefs, reviewRateBps: null },
      bandDistribution: distribution,
      weekly: weeklyRows.map((w) => ({ week: w.week, n: w.n, band: periodBand(w.bands.filter((b): b is Band => (BANDS as readonly string[]).includes(b)), minReviews) })),
      clausesMostCited: clauses,
      reviews: reviews.map((r) => ({ ...r, decidedAt: isoReq(r.decidedAt) })),
      challenges: challenges[0] ?? { submitted: 0, decided: 0, revised: 0, overturned: 0 },
    });
  },
});

export const getReviewDetail = defineQuery(GetReviewDetail, {
  authorize: isPract,
  handler: async (ctx, input) => {
    const review = await reviewById(ctx.tx, input.reviewId);
    if (!review || review.authorPractitionerId !== ctx.actor.practitionerId || review.status !== 'decided' || !review.isDecisive) return fail(QUALITY_ERRORS.notFound);
    const a = await assessmentById(ctx.tx, review.assessmentId);
    if (!a) return fail(QUALITY_ERRORS.notFound);
    const issues = await issuesForReview(ctx.tx, review.id);
    const messages = await messagesForIssues(ctx.tx, issues.map((i) => i.id));
    const ch = await challengeForReview(ctx.tx, review.id);
    const windowOpen = a.challengeWindowClosesAt !== null && new Date(a.challengeWindowClosesAt) > new Date(ctx.now) && ch === null;
    const timeline = [
      { kind: 'review_started', at: review.startedAt },
      ...(review.decidedAt ? [{ kind: 'decided', at: review.decidedAt }] : []),
      ...(ch?.submittedAt ? [{ kind: 'challenge_submitted', at: ch.submittedAt }] : []),
    ];
    return ok({
      reviewId: review.id,
      assessmentId: review.assessmentId,
      submissionId: review.submissionId,
      itemId: review.itemId,
      refereeLabel: labelOf(review.refereeQualificationId) ?? 'RF-000000',
      fieldId: review.fieldId,
      isAdjacentField: review.isAdjacentField,
      standardVersionId: review.standardVersionId,
      decision: review.decision ?? 'approved',
      outcomeType: review.outcomeType,
      band: review.band as Band | null,
      coverMessage: review.coverMessage,
      decidedAt: isoReq(review.decidedAt),
      reworkRound: review.reworkRound,
      assessmentStatus: a.status,
      challengeWindowClosesAt: a.challengeWindowClosesAt,
      challengeWindowOpen: windowOpen,
      challenge: ch ? { challengeId: ch.id, ref: ch.ref, status: ch.status } : null,
      issues: issueViews(issues, messages),
      timeline: timeline.map((t) => ({ kind: t.kind, at: isoReq(t.at) })),
    });
  },
});

void reviewsForAssessment;
