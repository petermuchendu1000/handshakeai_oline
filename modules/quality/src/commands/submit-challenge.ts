/**
 * quality.SubmitChallenge (16 §5.1, §3.4; E-28): window open; ≥ 1 point; statement ≥ 50 words (≤ 5,000 chars);
 * one open challenge per subject. Starts `SLA-CHALLENGE` (business days `C10.challenge_sla_business_days`, contracting
 * entity calendar), locks the challenged issues, emits `quality.challenge.submitted` and attempts assignment in the
 * same transaction (C10).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityChallengeSubmitted } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { CHALLENGE_STATEMENT_MIN_WORDS, wordCount } from '../domain/review';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { calendarId, challengeById, pointsOf, setChallengeStatus, startChallengeClock } from '../infra/challenges';
import { setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { paramWithRef, qfail, tid } from './common';
import { tryAssign } from './challenge-common';

export const SubmitChallenge = defineCommand({
  name: 'quality.SubmitChallenge',
  input: z.object({ challengeId: z.uuid() }),
  output: z.object({ challengeId: z.uuid(), ref: z.string(), status: z.string(), slaClockId: z.uuid(), assignment: z.string() }),
  consequential: false,
  errors: ['QUALITY.CHALLENGE_WINDOW_CLOSED', 'QUALITY.CHALLENGE_ALREADY_OPEN', 'QUALITY.STATEMENT_TOO_SHORT'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const c = await challengeById(w, input.challengeId, true);
      if (!c || c.practitionerId !== practitionerIdOf(ctx.actor)) return qfail('notFound');
      if (c.status !== 'draft') return qfail('invalidTransition');
      if (c.windowClosesAt <= ctx.now) return qfail('challengeWindowClosed');
      if (wordCount(c.statement) < CHALLENGE_STATEMENT_MIN_WORDS || (c.statement ?? '').length > 5000) return qfail('statementTooShort', { minWords: CHALLENGE_STATEMENT_MIN_WORDS });
      const points = await pointsOf(w, c.id);
      if (points.length === 0) return qfail('challengeNeedsPoint');
      const sla = await paramWithRef(ctx, 'C10.challenge_sla_business_days');
      if (!sla.ok) return sla;
      const calendar = await calendarId(w, 'GB-ENG');
      return guarded(w, async (sql) => {
        const clockId = await startChallengeClock(sql, { challengeId: c.id, labOrgId: c.labOrgId, practitionerId: c.practitionerId, targetValue: sla.value.value, parameterVersionRef: sla.value.ref, calendarId: calendar, correlationId: ctx.actor.correlationId });
        if (!(await setChallengeStatus(sql, c.id, ['draft'], 'submitted', { submittedAt: ctx.now, slaClockId: clockId }))) return qfail('challengeAlreadyOpen');
        for (const p of points) if (p.issueId) await setIssueStatus(sql, p.issueId, ['open', 'replied'], 'challenged');
        const subjectId = c.reviewId ? tid('rev', c.reviewId) : c.calibrationResultId ? tid('clx', c.calibrationResultId) : (c.qualificationResultId as string);
        const e = await ctx.emit(QualityChallengeSubmitted, { challenge_id: tid('chl', c.id), subject_type: c.subjectType, subject_id: subjectId, sla_clock_id: clockId }, { aggregateId: c.id, tenantId: c.labOrgId, subjectPractitionerId: c.practitionerId });
        if (!e.ok) return e;
        const assigned = await tryAssign(ctx, sql, w, c.id, null);
        if (!assigned.ok) return assigned;
        return ok({ challengeId: c.id, ref: c.ref, status: assigned.value.assigned ? 'assigned' : 'submitted', slaClockId: clockId, assignment: assigned.value.assigned ? assigned.value.rule : assigned.value.reason });
      });
    }),
});
