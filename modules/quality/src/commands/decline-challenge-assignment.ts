/**
 * quality.DeclineChallengeAssignment (16 §5.1, §3.4; A-14, E-45): the second Referee declares a conflict or is
 * unavailable; the challenge returns to `submitted` and is reassigned; the clock continues (no pause reason exists).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { challengeById, setChallengeStatus } from '../infra/challenges';
import { endReview, reviewsForAssessment } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { assessmentOfChallenge, tryAssign } from './challenge-common';

export const DeclineChallengeAssignment = defineCommand({
  name: 'quality.DeclineChallengeAssignment',
  input: z.object({ challengeId: z.uuid(), reason: z.enum(['conflict_of_interest', 'unavailable']) }),
  output: z.object({ challengeId: z.uuid(), reassigned: z.boolean() }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const me = practitionerIdOf(ctx.actor);
      const c = await challengeById(w, input.challengeId, true);
      if (!c || c.secondRefereePractitionerId !== me || c.status !== 'assigned') return qfail('notFound');
      const subject = await assessmentOfChallenge(w, c);
      return guarded(w, async (sql) => {
        if (subject?.assessment) for (const r of await reviewsForAssessment(w, subject.assessment.id)) if (r.challengeId === c.id && r.status === 'in_progress') await endReview(sql, r.id, 'released');
        const exclusions = [...c.conflictExclusions, ...(input.reason === 'conflict_of_interest' ? [{ practitioner_id: me, rule: 'declared_conflict' }] : [{ practitioner_id: me, rule: 'declined' }])];
        if (!(await setChallengeStatus(sql, c.id, ['assigned'], 'submitted', { clearAssignment: true, conflictExclusions: exclusions }))) return qfail('invalidTransition');
        const r = await tryAssign(ctx, sql, w, c.id, null);
        if (!r.ok) return r;
        return ok({ challengeId: c.id, reassigned: r.value.assigned });
      });
    }),
});
