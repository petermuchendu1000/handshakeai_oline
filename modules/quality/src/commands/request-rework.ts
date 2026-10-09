/**
 * quality.RequestRework (16 §5.1, §3.1, §4.2 step 5; W-05): needs ≥ 1 must-fix issue; rework time is paid (C1). At
 * the policy's rework cap the request becomes an escalation with reason `rework_cap_reached` (D-48, Q-INV-15).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { reworkOrEscalate } from '../domain/review';
import { isPractitioner } from '../infra/access';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { rework } from './decide-common';
import { escalate, mustFixCount, openReviewOfActor } from './review-common';

export const RequestRework = defineCommand({
  name: 'quality.RequestRework',
  input: z.object({ reviewId: z.uuid(), band: z.enum(['below', 'approaching', 'meets', 'exceeds']), coverMessage: z.string().trim().min(1).max(5000) }),
  output: z.object({ reviewId: z.uuid(), assessmentStatus: z.string(), escalated: z.boolean(), windowClosesAt: z.string().nullable() }),
  consequential: false,
  errors: ['QUALITY.REWORK_REQUIRES_MUST_FIX'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rc = await openReviewOfActor(ctx, w, input.reviewId, ['standard', 'escalation']);
      if (!rc.ok) return rc;
      if (rc.value.review.blindFirst && !rc.value.review.ownVerdictRecordedAt) return qfail('invalidDecision', { reason: 'own_verdict_first' });
      const counts = await mustFixCount(w, input.reviewId);
      if (counts.total === 0) return qfail('reworkRequiresMustFix');
      const cap = rc.value.policy?.reworkRoundCap ?? null;
      const next = reworkOrEscalate(rc.value.assessment.reworkRound, cap);
      return guarded<{ reviewId: string; assessmentStatus: string; escalated: boolean; windowClosesAt: string | null }>(w, async (sql) => {
        if (next.kind === 'escalate' && rc.value.review.reviewKind === 'standard') {
          const e = await escalate(ctx, sql, rc.value, 'rework_cap_reached', 'second_referee');
          if (!e.ok) return e;
          return ok({ reviewId: input.reviewId, assessmentStatus: 'escalated', escalated: true, windowClosesAt: null });
        }
        const r = await rework(ctx, sql, rc.value, input.band, input.coverMessage, counts.total);
        if (!r.ok) return r;
        return ok({ ...r.value, escalated: false });
      });
    }),
});
