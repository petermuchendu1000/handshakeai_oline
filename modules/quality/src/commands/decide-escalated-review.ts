/**
 * quality.DecideEscalatedReview (16 §5.1, §3.1; W-05): the second Referee or Standards Author decides an escalation:
 * approve, request rework (unless the cap was the reason), or not accept — which keeps every must-fix issue open with
 * reasoning and records DR `REVIEW/not_accepted` (C10; C1, C5 noted; 17 applies D-26). Approve and rework record
 * DR `REVIEW/escalation_decided` because the command is consequential (35 R-027 list). [decided in build: the action
 * name; seeded by 20261009160900.]
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualitySubmissionNotAccepted } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { setAssessmentStatus } from '../infra/assessments';
import { decideReview, openDraftIssues } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { addDays, plain, qfail, tid } from './common';
import { approve, decisionObservation, rework } from './decide-common';
import { challengeWindowDays, mustFixCount, openReviewOfActor } from './review-common';

export const DecideEscalatedReview = defineCommand({
  name: 'quality.DecideEscalatedReview',
  input: z.object({
    reviewId: z.uuid(),
    decision: z.enum(['approved', 'rework_requested', 'not_accepted']),
    band: z.enum(['below', 'approaching', 'meets', 'exceeds']),
    reasoning: z.string().trim().min(40).max(5000),
    coverMessage: z.string().trim().max(5000).optional(),
    reasonCode: z.string().default('not_accepted'),
  }),
  output: z.object({ reviewId: z.uuid(), assessmentStatus: z.string(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'REVIEW',
  errors: ['QUALITY.INVALID_DECISION'],
  commitments: ['C10', 'C5', 'C1'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['escalation']);
      if (!rc.ok) return rc;
      const a = rc.value.assessment;
      const counts = await mustFixCount(w, input.reviewId);
      if (input.decision === 'rework_requested' && (rc.value.review.escalationReason === 'rework_cap_reached' || counts.total === 0)) return qfail('invalidDecision');
      if (input.decision === 'not_accepted' && counts.total === 0) return qfail('invalidDecision', { reason: 'not_accepted_needs_must_fix' });
      const dr = await ctx.recordDecision({
        action: input.decision === 'not_accepted' ? 'REVIEW/not_accepted' : 'REVIEW/escalation_decided',
        reasonCode: `REVIEW/${input.decision === 'not_accepted' ? 'not_accepted' : input.decision === 'approved' ? 'upheld' : 'revised'}`,
        reasoning: input.reasoning,
        subject: { type: 'review', id: tid('rev', input.reviewId) },
        subjectPractitionerId: a.authorPractitionerId,
        ...(a.labOrgId ? { labOrgId: a.labOrgId } : {}),
        actorFieldId: a.fieldId,
        commitments: input.decision === 'not_accepted' ? ['C10', 'C5', 'C1'] : ['C10'],
        reviewRoute: { type: 'challenge', slaCode: 'SLA-CHALLENGE' },
      });
      if (!dr.ok) return dr;
      const drId = plain(dr.value.decisionRecordId);
      return guarded(w, async (sql) => {
        if (input.decision === 'approved') {
          const r = await approve(ctx, sql, rc.value, input.band, false);
          return r.ok ? ok({ reviewId: input.reviewId, assessmentStatus: r.value.assessmentStatus, decisionRecordId: drId }) : r;
        }
        if (input.decision === 'rework_requested') {
          const r = await rework(ctx, sql, rc.value, input.band, input.coverMessage ?? input.reasoning, counts.total);
          return r.ok ? ok({ reviewId: input.reviewId, assessmentStatus: r.value.assessmentStatus, decisionRecordId: drId }) : r;
        }
        const days = await challengeWindowDays(ctx, rc.value.policy);
        if (!days.ok) return days;
        await openDraftIssues(sql, input.reviewId);
        if (!(await setAssessmentStatus(sql, a.id, ['escalated'], 'not_accepted', { decidedAt: ctx.now, challengeWindowClosesAt: addDays(ctx.now, days.value) }))) return qfail('invalidTransition');
        if (!(await decideReview(sql, input.reviewId, { decision: 'not_accepted', band: input.band, outcomeType: 'not_accepted', coverMessage: input.coverMessage ?? null, isExemplary: false, decidedAt: ctx.now }))) return qfail('invalidTransition');
        await decisionObservation(ctx, sql, rc.value, 'rework');
        const e = await ctx.emit(QualitySubmissionNotAccepted, { assessment_id: tid('sba', a.id), submission_id: tid('sub', a.submissionId), brief_id: tid('brf', a.briefId), decision_record_id: tid('dcr', drId) }, { aggregateId: a.id, tenantId: a.labOrgId, subjectPractitionerId: a.authorPractitionerId });
        if (!e.ok) return e;
        return ok({ reviewId: input.reviewId, assessmentStatus: 'not_accepted', decisionRecordId: drId });
      });
    }),
});
