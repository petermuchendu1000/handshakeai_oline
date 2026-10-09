/**
 * quality.StartReview (16 §5.1, §3.2, §4.2; W-05, E-45, A-14): reserves the oldest eligible assessment in the
 * Referee's active qualified fields (or a named one), or opens the review of an escalation, a challenge or a
 * double-blind sample. Guards: field-qualified (C10, Q-INV-1), never own work (D-55), referral and co-author
 * conflicts, load cap (D-34). Emits `quality.review.started`, on which 15 opens the paid review session (C1, R-038).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityReviewStarted } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { drawBelow, drawHex } from '../domain/sampling';
import { underLoadCap } from '../domain/review';
import { assessmentById, policyById, setAssessmentStatus } from '../infra/assessments';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { challengeById } from '../infra/challenges';
import { assignmentsOf, qualificationsOf } from '../infra/referees';
import { decisiveStartedSince, insertReview, pickNextAssessment, reviewById, reviewsForAssessment } from '../infra/reviews';
import { guarded, q } from '../infra/sql';
import { StaffingListReferralLinks, tryUpstream } from '../infra/upstream';
import { qualityPorts } from '../runtime';
import { addMinutes, param, qfail, tid } from './common';

export const StartReview = defineCommand({
  name: 'quality.StartReview',
  input: z.object({
    kind: z.enum(['standard', 'escalation', 'challenge', 'double_blind', 'item_adjudication']).default('standard'),
    assessmentId: z.uuid().optional(),
    engagementId: z.uuid().optional(),
    challengeId: z.uuid().optional(),
  }),
  output: z.object({ reviewId: z.uuid(), assessmentId: z.uuid(), reservedUntil: z.string(), blindFirst: z.boolean() }),
  consequential: false,
  errors: ['QUALITY.REFEREE_NOT_QUALIFIED', 'QUALITY.CONFLICT_OF_INTEREST', 'QUALITY.SELF_REVIEW', 'QUALITY.REVIEW_LOAD_CAP', 'QUALITY.QUEUE_EMPTY'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const me = practitionerIdOf(ctx.actor);
      const quals = (await qualificationsOf(w, me)).filter((qq) => qq.status === 'active');
      if (quals.length === 0) return qfail('refereeNotQualified');
      const reservation = await param(ctx, 'quality.review_reservation_minutes');
      if (!reservation.ok) return reservation;
      const reservedUntil = addMinutes(ctx.now, reservation.value);

      let assessmentId: string;
      let challengeId: string | null = null;
      let escalationReason: string | null = null;
      if (input.kind === 'challenge') {
        if (!input.challengeId) return qfail('notFound');
        const c = await challengeById(w, input.challengeId, true);
        if (!c || c.status !== 'assigned' || c.secondRefereePractitionerId !== me || !c.reviewId) return qfail('conflictOfInterest');
        const original = await reviewById(w, c.reviewId);
        if (!original) return qfail('notFound');
        const existing = (await reviewsForAssessment(w, original.assessmentId)).find((r) => r.challengeId === c.id && r.status === 'in_progress');
        if (existing) return ok({ reviewId: existing.id, assessmentId: existing.assessmentId, reservedUntil: existing.reservedUntil ?? reservedUntil, blindFirst: existing.blindFirst });
        assessmentId = original.assessmentId;
        challengeId = c.id;
      } else if (input.kind === 'escalation') {
        if (!input.assessmentId) return qfail('notFound');
        const a = await assessmentById(w, input.assessmentId, true);
        if (!a || a.status !== 'escalated') return qfail('queueEmpty');
        assessmentId = a.id;
        escalationReason = (await reviewsForAssessment(w, a.id)).filter((r) => r.decision === 'escalated').at(-1)?.escalationReason ?? 'rework_cap_reached';
      } else if (input.kind === 'double_blind') {
        // Decided standard reviews drawn for a double-blind second review (16 §4.2 step 3, draw domain `double`).
        const candidates = await q(w)<{ review_id: string; assessment_id: string; referee: string; author: string; rate: number; key_version: number }[]>`
          select r.id as review_id, r.assessment_id, r.referee_practitioner_id as referee, r.author_practitioner_id as author,
                 p.referee_double_review_rate_bps as rate, p.sampling_key_version as key_version
            from quality.reviews r join quality.submission_assessments a on a.id = r.assessment_id join quality.review_policies p on p.id = a.review_policy_id
           where r.review_kind = 'standard' and r.status = 'decided' and r.field_id = any(${quals.map((x) => x.fieldId)})
             and r.referee_practitioner_id <> ${me} and r.author_practitioner_id <> ${me} and p.referee_double_review_rate_bps > 0
             and not exists (select 1 from quality.reviews d where d.assessment_id = r.assessment_id and d.review_kind = 'double_blind' and d.status in ('in_progress','decided'))
           order by r.decided_at limit 200`;
        const keys = qualityPorts().samplingKeys;
        const pick = candidates.find((c) => {
          const d = drawHex(keys, c.key_version, 'double', c.review_id);
          return d !== null && drawBelow(d, c.rate);
        });
        if (!pick) return qfail('queueEmpty');
        assessmentId = pick.assessment_id;
      } else {
        const hold = await param(ctx, 'quality.same_referee_hold_hours');
        if (!hold.ok) return hold;
        const referrals = (await tryUpstream(ctx.query, ctx.tx, StaffingListReferralLinks, { practitionerId: me })) ?? [];
        const assignments = await assignmentsOf(w, me);
        const next = await pickNextAssessment(w, {
          practitionerId: me,
          fieldIds: quals.map((x) => x.fieldId),
          projectIds: assignments.length > 0 ? assignments.map((a) => a.projectId) : null,
          excludedAuthorIds: referrals.map((r) => r.practitionerId),
          assessmentId: input.assessmentId ?? null,
          engagementId: input.engagementId ?? null,
          holdHours: hold.value,
          nowIso: ctx.now,
        });
        if (!next) return qfail('queueEmpty');
        assessmentId = next.assessmentId;
      }

      const a = await assessmentById(w, assessmentId, true);
      if (!a) return qfail('notFound');
      if (a.authorPractitionerId === me) return qfail('selfReview');
      const qual = quals.find((x) => x.fieldId === a.fieldId);
      if (!qual) return qfail('refereeNotQualified', { fieldId: a.fieldId });
      const policy = a.reviewPolicyId ? await policyById(w, a.reviewPolicyId) : null;
      const decisive = input.kind !== 'double_blind';
      if (decisive) {
        let cap = policy?.reviewLoadCapPerDay ?? qual.loadCapPerDay ?? null;
        if (cap === null) {
          const p = await param(ctx, `quality.referee_daily_review_cap.${a.briefType}`);
          if (!p.ok) return p;
          cap = p.value;
        }
        const started = await decisiveStartedSince(w, me, new Date(new Date(ctx.now).getTime() - 86400000).toISOString());
        if (!underLoadCap(started, cap)) return qfail('reviewLoadCap', { cap });
      }
      if (input.kind === 'escalation' || input.kind === 'double_blind') {
        const prior = await reviewsForAssessment(w, a.id);
        if (prior.some((r) => r.refereePractitionerId === me && r.reviewKind !== 'double_blind')) return qfail('conflictOfInterest', { reason: 'reviewed_this_submission' });
      }
      const blindFirst = input.kind === 'double_blind' ? true : input.kind === 'challenge' ? a.briefType === 'pairwise' || a.briefType === 'ranked' : policy?.blindFirst ?? false;
      return guarded(w, async (sql) => {
        const reviewId = await insertReview(sql, {
          labOrgId: a.labOrgId,
          assessmentId: a.id,
          submissionId: a.submissionId,
          itemId: a.itemId,
          authorPractitionerId: a.authorPractitionerId,
          reviewKind: input.kind,
          refereePractitionerId: me,
          refereeQualificationId: qual.id,
          fieldId: a.fieldId,
          isAdjacentField: false,
          standardVersionId: a.standardVersionId,
          challengeId,
          escalationReason,
          escalatedTo: null,
          blindFirst,
          reworkRound: a.reworkRound,
          reservedUntil,
        });
        if (input.kind === 'standard') {
          const moved = await setAssessmentStatus(sql, a.id, ['awaiting_review'], 'in_review');
          if (!moved) return qfail('queueEmpty');
        }
        const e = await ctx.emit(QualityReviewStarted, { review_id: tid('rev', reviewId), assessment_id: tid('sba', a.id), referee_practitioner_id: tid('prc', me), review_kind: input.kind }, { aggregateId: reviewId, tenantId: a.labOrgId, subjectPractitionerId: me });
        if (!e.ok) return e;
        return ok({ reviewId, assessmentId: a.id, reservedUntil, blindFirst });
      });
    }),
});
