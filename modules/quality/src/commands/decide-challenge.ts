/**
 * quality.DecideChallenge (16 §5.1, §3.4, §4.3; A-14, W-05): the assigned second Referee gives an outcome and
 * reasoning for every point (QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT); DR `REVIEW/<outcome>` (C10, + C5 when
 * acceptance changes); `StopClock`; effects only ever towards acceptance (C5); `quality.challenge.decided`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityChallengeDecided, QualitySubmissionAccepted } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { challengeEffect, issueAfterDecision, missingPoints, overallOutcome, type DecidedPoint } from '../domain/challenge';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { setAssessmentStatus } from '../infra/assessments';
import { challengeById, clockFacts, insertDecision, pointsOf, setChallengeStatus, setPointOutcome, stopClock } from '../infra/challenges';
import { disputeGoldItem } from '../infra/gold';
import { decideReview, issuesForReview, reviewsForAssessment, setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';
import { assessmentOfChallenge } from './challenge-common';
import { finaliseItem } from './finalise-core';

const BAND = z.enum(['below', 'approaching', 'meets', 'exceeds']);

export const DecideChallenge = defineCommand({
  name: 'quality.DecideChallenge',
  input: z.object({
    challengeId: z.uuid(),
    points: z.array(z.object({ pointId: z.uuid(), outcome: z.enum(['upheld', 'revised', 'overturned']), reasoning: z.string().trim().min(1).max(5000) })).min(1),
    reasoning: z.string().trim().min(40).max(5000),
    newBand: BAND.optional(),
    newDecision: z.enum(['approved', 'rework_requested', 'not_accepted']).optional(),
  }),
  output: z.object({ challengeId: z.uuid(), outcome: z.string(), effect: z.string(), decisionRecordId: z.string(), onTime: z.boolean() }),
  consequential: true,
  reasonFamily: 'REVIEW',
  commitments: ['C10', 'C5'],
  errors: ['QUALITY.DECISION_MUST_ADDRESS_EVERY_POINT', 'QUALITY.CONFLICT_OF_INTEREST'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const me = practitionerIdOf(ctx.actor);
      const c = await challengeById(w, input.challengeId, true);
      if (!c) return qfail('notFound');
      if (c.status !== 'assigned' || c.secondRefereePractitionerId !== me) return qfail('conflictOfInterest');
      if (c.conflictExclusions.some((e) => e.practitioner_id === me) || c.practitionerId === me) return qfail('conflictOfInterest');
      const stored = await pointsOf(w, c.id);
      const given = new Map(input.points.map((p) => [p.pointId, { outcome: p.outcome, reasoning: p.reasoning }]));
      const missing = missingPoints(stored.map((p) => p.id), given);
      if (missing.length > 0 || input.points.some((p) => !stored.some((s) => s.id === p.pointId))) return qfail('decisionMustAddressEveryPoint', { missing: missing.length });
      const subject = await assessmentOfChallenge(w, c);
      const mustFixIds = new Set(subject ? (await issuesForReview(w, subject.review.id)).filter((i) => i.severity === 'must_fix').map((i) => i.id) : []);
      const decided: DecidedPoint[] = stored.map((p) => ({ pointKind: p.pointKind as DecidedPoint['pointKind'], outcome: given.get(p.id)?.outcome as DecidedPoint['outcome'], reasoning: given.get(p.id)?.reasoning ?? '', isMustFixIssue: p.issueId !== null && mustFixIds.has(p.issueId) }));
      const outcome = overallOutcome(decided);
      const effect = challengeEffect({
        subject: c.subjectType,
        assessmentStatus: subject?.assessment?.status ?? null,
        originalDecision: (subject?.review.decision as 'approved' | 'rework_requested' | 'not_accepted' | null) ?? null,
        outcome,
        points: decided,
        newDecision: input.newDecision ?? null,
        newBand: input.newBand ?? null,
      });
      if ('error' in effect) return qfail('invalidDecision', { reason: 'moves_away_from_acceptance' });
      const clock = await clockFacts(w, c.slaClockId);
      const onTime = clock.dueAt === null || ctx.now <= clock.dueAt;
      const dr = await ctx.recordDecision({
        action: `REVIEW/${outcome}` as `${string}/${string}`,
        reasonCode: reasonIn(`REVIEW/${outcome}`, outcome),
        reasoning: input.reasoning,
        subject: { type: 'challenge', id: tid('chl', c.id) },
        subjectPractitionerId: c.practitionerId,
        ...(c.labOrgId ? { labOrgId: c.labOrgId } : {}),
        actorFieldId: c.fieldId,
        commitments: effect.accepts ? ['C10', 'C5'] : ['C10'],
        reviewRoute: { type: 'standing_review_if_restriction', slaCode: 'SLA-APPEAL' },
        facts: { points: decided.length, on_time: onTime, effect: effect.effect },
      });
      if (!dr.ok) return dr;
      const drId = plain(dr.value.decisionRecordId);
      return guarded(w, async (sql) => {
        for (const p of stored) {
          const g = given.get(p.id) as { outcome: string; reasoning: string };
          await setPointOutcome(sql, p.id, g.outcome, g.reasoning);
          if (p.issueId) await setIssueStatus(sql, p.issueId, ['challenged'], issueAfterDecision(g.outcome as DecidedPoint['outcome']), { resolvedAt: ctx.now, withdrawnReason: 'overturned_on_challenge' });
        }
        await insertDecision(sql, { labOrgId: c.labOrgId, challengeId: c.id, outcome, decidedByPractitionerId: me, decidedByRole: c.assignmentRule === 'standards_author' ? 'standards_author' : c.assignmentRule === 'parent_field' ? 'cross_panel_referee' : 'second_referee', newDecision: effect.newDecision, newBand: input.newBand ?? null, effect: effect.effect, decisionRecordId: drId, onTime });
        if (!(await setChallengeStatus(sql, c.id, ['assigned'], 'decided', { decidedAt: ctx.now }))) return qfail('invalidTransition');
        if (c.slaClockId) await stopClock(sql, c.slaClockId, 'decided', ctx.actor.correlationId);
        if (subject?.assessment) {
          const open = (await reviewsForAssessment(w, subject.assessment.id)).find((r) => r.challengeId === c.id && r.status === 'in_progress');
          if (open) await decideReview(sql, open.id, { decision: effect.newDecision ?? (subject.review.decision as string), band: input.newBand ?? subject.review.band, outcomeType: (effect.newDecision ?? subject.review.decision) === 'approved' ? 'approved' : (effect.newDecision ?? subject.review.decision) === 'not_accepted' ? 'not_accepted' : 'returned_for_rework', coverMessage: null, isExemplary: false, decidedAt: ctx.now });
          if (effect.accepts) {
            const a = subject.assessment;
            if (!(await setAssessmentStatus(sql, a.id, ['rework_requested', 'not_accepted'], 'accepted', { acceptedVia: 'challenge_outcome', decidedAt: ctx.now }))) return qfail('invalidTransition');
            const e = await ctx.emit(QualitySubmissionAccepted, { assessment_id: tid('sba', a.id), submission_id: tid('sub', a.submissionId), brief_id: tid('brf', a.briefId), item_id: tid('itm', a.itemId), engagement_id: tid('eng', a.engagementId), accepted_via: 'challenge_outcome', purpose: a.purpose }, { aggregateId: a.id, tenantId: a.labOrgId, subjectPractitionerId: a.authorPractitionerId });
            if (!e.ok) return e;
            const f = await finaliseItem(ctx, sql, w, a.itemId, 'challenge_outcome');
            if (!f.ok) return f;
          }
        }
        if (c.subjectType === 'calibration_reference' && c.goldItemId && outcome !== 'upheld') await disputeGoldItem(sql, c.goldItemId, ctx.now);
        const subjectId = c.reviewId ? tid('rev', c.reviewId) : c.calibrationResultId ? tid('clx', c.calibrationResultId) : (c.qualificationResultId as string);
        const e = await ctx.emit(QualityChallengeDecided, { challenge_id: tid('chl', c.id), subject_type: c.subjectType, subject_id: subjectId, outcome, effect_on_assessment: effect.effect, new_band: input.newBand ?? null, decision_record_id: tid('dcr', drId), on_time: onTime }, { aggregateId: c.id, tenantId: c.labOrgId, subjectPractitionerId: c.practitionerId });
        if (!e.ok) return e;
        return ok({ challengeId: c.id, outcome, effect: effect.effect, decisionRecordId: drId, onTime });
      });
    }),
});
