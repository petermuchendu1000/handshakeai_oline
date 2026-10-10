/**
 * Challenge queries (16 §5.2): one challenge (E-28 for the challenger, A-14 for the assigned second Referee or QA
 * lead) and the QA lead / second-Referee queue (A-14). The second Referee never sees the original Referee; the QA
 * lead sees both as pseudonyms (D-40, Q-15).
 */
import { defineQuery, fail, ok, type QueryContext } from '@pantheons/kernel';
import { GetChallenge, GetChallengeQueue } from '@pantheons/contracts/quality';
import { QUALITY_ERRORS } from '../domain/errors';
import { challengeById, challengeForReview, clockFacts, decisionOf, pointsOf, type ChallengeRow } from '../infra/challenges';
import { reviewById } from '../infra/reviews';
import { q } from '../infra/sql';
import { isoOrNull, isPract, isStaff, labelOf } from './common';

type ViewerRole = 'challenger' | 'second_referee' | 'staff';

async function viewerRole(ctx: QueryContext, c: ChallengeRow): Promise<ViewerRole | null> {
  if (isStaff(ctx.actor)) {
    const rows = await q(ctx.tx)<{ ok: boolean }[]>`select coalesce(app.staff_can('quality:read', ${c.labOrgId}::uuid, ${c.fieldId}::uuid), false) as ok`;
    return rows[0]?.ok ? 'staff' : null;
  }
  if (isPract(ctx.actor)) {
    if (c.practitionerId === ctx.actor.practitionerId) return 'challenger';
    if (c.secondRefereePractitionerId === ctx.actor.practitionerId) return 'second_referee';
  }
  return null;
}

export const getChallenge = defineQuery(GetChallenge, {
  authorize: (a) => isPract(a) || isStaff(a),
  handler: async (ctx, input) => {
    const c = input.challengeId ? await challengeById(ctx.tx, input.challengeId) : input.reviewId ? await challengeForReview(ctx.tx, input.reviewId) : null;
    if (!c) return ok(null);
    const role = await viewerRole(ctx, c);
    if (!role) return fail(QUALITY_ERRORS.notFound);
    const points = await pointsOf(ctx.tx, c.id);
    const decision = await decisionOf(ctx.tx, c.id);
    const clock = await clockFacts(ctx.tx, c.slaClockId);
    const originalReferee = c.reviewId ? await reviewById(ctx.tx, c.reviewId) : null;
    // The second Referee must not learn who the original Referee was (Q-15); only the QA lead sees that pseudonym.
    const originalRefereeLabel = role === 'staff' && originalReferee ? labelOf(originalReferee.refereeQualificationId) : null;
    return ok({
      challengeId: c.id,
      ref: c.ref,
      subjectType: c.subjectType,
      reviewId: c.reviewId,
      status: c.status,
      statement: c.statement,
      attachmentCount: c.attachmentFileIds.length,
      points: points.map((p) => ({ pointId: p.id, pointKind: p.pointKind as 'overall_outcome' | 'issue' | 'clause_applied' | 'criterion_band' | 'reference_verdict', issueId: p.issueId, criterionKey: p.criterionKey, outcome: p.outcome as 'upheld' | 'revised' | 'overturned' | null, outcomeReasoning: p.outcomeReasoning })),
      windowClosesAt: c.windowClosesAt,
      submittedAt: c.submittedAt,
      assignedAt: c.assignedAt,
      decidedAt: c.decidedAt,
      assignmentRule: c.assignmentRule,
      assignmentNote: role === 'challenger' ? null : c.assignmentNote,
      dueAt: clock.dueAt,
      slaStatus: clock.status,
      secondRefereeLabel: role === 'challenger' ? null : c.secondRefereePractitionerId ? labelOf(c.secondRefereePractitionerId) : null,
      originalRefereeLabel,
      viewerRole: role,
      decision: decision ? { outcome: decision.outcome, newDecision: decision.newDecision, newBand: decision.newBand, effect: decision.effect, decisionRecordId: decision.decisionRecordId, onTime: decision.onTime } : null,
    });
  },
});

export const getChallengeQueue = defineQuery(GetChallengeQueue, {
  authorize: (a) => isPract(a) || isStaff(a),
  handler: async (ctx, input) => {
    const staff = isStaff(ctx.actor);
    const me = ctx.actor.practitionerId ?? null;
    const rows = await q(ctx.tx)<{
      id: string; ref: string; field_id: string; subject_type: string; status: string; submitted_at: string | null; sla_clock_id: string | null;
      assignment_rule: string | null; second_referee: string | null; review_id: string | null; exclusions: number; outcome: string | null;
    }[]>`
      select c.id, c.ref, c.field_id, c.subject_type, c.status, c.submitted_at, c.sla_clock_id, c.assignment_rule,
             c.second_referee_practitioner_id as second_referee, c.review_id,
             coalesce(jsonb_array_length(c.conflict_exclusions), 0)::int as exclusions,
             (select d.outcome from quality.challenge_decisions d where d.challenge_id = c.id) as outcome
        from quality.challenges c
       where (${staff} or c.second_referee_practitioner_id = ${me})
         and (${input.status === 'all'} or (${input.status === 'open'} and c.status in ('submitted', 'assigned')) or (${input.status === 'decided'} and c.status = 'decided'))
       order by c.submitted_at desc nulls last limit 200`;
    const result = [];
    for (const r of rows) {
      const clock = await clockFacts(ctx.tx, r.sla_clock_id);
      const original = staff && r.review_id ? await reviewById(ctx.tx, r.review_id) : null;
      result.push({
        challengeId: r.id, ref: r.ref, fieldId: r.field_id, subjectType: r.subject_type, status: r.status, submittedAt: isoOrNull(r.submitted_at),
        dueAt: clock.dueAt, slaStatus: clock.status, assignmentRule: r.assignment_rule,
        secondRefereeLabel: r.second_referee ? labelOf(r.second_referee) : null,
        originalRefereeLabel: original ? labelOf(original.refereeQualificationId) : null,
        exclusionCount: r.exclusions, outcome: r.outcome,
      });
    }
    const counts = await q(ctx.tx)<{ submitted: number; assigned: number; atRisk: number; breached: number; decided30d: number }[]>`
      select count(*) filter (where c.status = 'submitted')::int as submitted,
             count(*) filter (where c.status = 'assigned')::int as assigned,
             count(*) filter (where cl.at_risk_at is not null and cl.status = 'running')::int as "atRisk",
             count(*) filter (where cl.status = 'breached')::int as breached,
             count(*) filter (where c.status = 'decided' and c.decided_at >= now() - interval '30 days')::int as decided30d
        from quality.challenges c left join platform.sla_clocks cl on cl.id = c.sla_clock_id
       where ${staff} or c.second_referee_practitioner_id = ${me}`;
    return ok({ rows: result, counts: counts[0] ?? { submitted: 0, assigned: 0, atRisk: 0, breached: 0, decided30d: 0 } });
  },
});
