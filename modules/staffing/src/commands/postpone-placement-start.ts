/**
 * staffing.PostponePlacementStart (14 §4.8, §5.4 `onEngagementNotice` timeline_change): a client postponement moves
 * `start_on` later on onboarding placements, never earlier; training time is paid regardless (C1, 17).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { placementsWhere, setStartOn } from '../infra/placements-repo';

export const PostponePlacementStart = defineCommand({
  name: 'staffing.PostponePlacementStart',
  input: z.object({ engagementId: z.uuid(), newStartOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  output: z.object({ moved: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    let moved = 0;
    for (const p of await placementsWhere(ctx.tx, { engagementId: input.engagementId, statuses: ['onboarding'] })) {
      if (input.newStartOn <= p.startOn) continue;
      await ctx.asWriter('staffing', (w) => setStartOn(w, p.id, input.newStartOn));
      moved += 1;
    }
    return ok({ moved });
  },
});
