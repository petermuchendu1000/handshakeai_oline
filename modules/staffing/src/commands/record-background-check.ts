/**
 * staffing.RecordBackgroundCheck (14 §5.4 `onBackgroundCheckChanged`, v1; E-10, E-20). `.required` opens the
 * `client_checks` step, `.started` moves it in progress, `.completed` with `clear` completes it; `needs_review` and
 * `.declined` keep it open (any adverse action goes through 18, C4; never an automatic ending, C2).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { placementsWhere, setStepStatus, stepsOf } from '../infra/placements-repo';
import { markReadyIfDue } from './_ready';

export const RecordBackgroundCheck = defineCommand({
  name: 'staffing.RecordBackgroundCheck',
  input: z.object({ practitionerId: z.uuid(), engagementId: z.uuid().nullable(), checkRef: z.string().min(1).max(200), phase: z.enum(['required', 'started', 'completed_clear', 'held']) }),
  output: z.object({ updated: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    let updated = 0;
    for (const p of await placementsWhere(ctx.tx, { practitionerId: input.practitionerId, statuses: ['onboarding', 'active'] })) {
      if (input.engagementId !== null && p.engagementId !== input.engagementId) continue;
      const step = (await stepsOf(ctx.tx, p.id)).find((s) => s.kind === 'client_checks');
      if (!step) continue;
      const to = input.phase === 'required' ? (step.status === 'not_required' ? 'not_started' : null) : input.phase === 'started' ? (step.status === 'not_started' ? 'in_progress' : null) : input.phase === 'completed_clear' ? 'done' : null;
      if (to === null) continue;
      if (await ctx.asWriter('staffing', (w) => setStepStatus(w, p.id, 'client_checks', to, ctx.now, input.checkRef))) updated += 1;
      if (to === 'done') {
        const r = await markReadyIfDue(ctx, p.id);
        if (!r.ok) return r;
      }
    }
    return ok({ updated });
  },
});
