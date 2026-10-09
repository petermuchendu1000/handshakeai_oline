/**
 * quality.WithdrawChallenge (16 §5.1, §3.4; E-28): the challenger withdraws; the clock stops; challenged issues go
 * back to open. Nothing about a withdrawn challenge counts against the practitioner (C10, Q-INV-16).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { challengeById, pointsOf, setChallengeStatus, stopClock } from '../infra/challenges';
import { setIssueStatus } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';

export const WithdrawChallenge = defineCommand({
  name: 'quality.WithdrawChallenge',
  input: z.object({ challengeId: z.uuid() }),
  output: z.object({ challengeId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const c = await challengeById(w, input.challengeId, true);
      if (!c || c.practitionerId !== practitionerIdOf(ctx.actor)) return qfail('notFound');
      const points = await pointsOf(w, c.id);
      return guarded(w, async (sql) => {
        if (!(await setChallengeStatus(sql, c.id, ['submitted', 'assigned'], 'withdrawn'))) return qfail('invalidTransition');
        if (c.slaClockId) await stopClock(sql, c.slaClockId, 'withdrawn', ctx.actor.correlationId);
        for (const p of points) if (p.issueId) await setIssueStatus(sql, p.issueId, ['challenged'], 'open');
        return ok({ challengeId: c.id, status: 'withdrawn' as const });
      });
    }),
});
