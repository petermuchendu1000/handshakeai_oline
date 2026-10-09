/**
 * `standing.RecomputeStandingStatus` (18 §3.8) and the nightly rebuild (`standing.rebuild_standing_statuses`, 18 §4.8
 * step 4): the projection is computed, never set; a change emits `standing.status.changed` (inside the SQL).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { allStatusPractitioners, recomputeStatus, statusOf } from '../infra/case-repo';
import { prc, uuidOf } from './shared';

export const REBUILD_STATUSES_JOB = 'standing.rebuild_standing_statuses';

export const RecomputeStandingStatus = defineCommand({
  name: 'standing.RecomputeStandingStatus',
  consequential: false,
  input: z.object({ practitionerId: z.string().min(1).optional(), batchSize: z.number().int().min(1).max(5000).default(1000) }),
  output: z.object({ recomputed: z.number().int(), drifted: z.array(z.string()) }),
  authorize: (actor) => isSystem(actor, REBUILD_STATUSES_JOB) || isSystem(actor),
  handler: async (ctx, input) => {
    const single = input.practitionerId ? uuidOf(input.practitionerId) : null;
    const ids = single ? [single] : await allStatusPractitioners(ctx.tx, input.batchSize, null);
    return ctx.asWriter('standing', async (w) => {
      const drifted: string[] = [];
      for (const id of ids) {
        const before = await statusOf(w, id);
        const after = await recomputeStatus(w, id);
        if (before && before.status !== after) drifted.push(prc(id));
      }
      return ok({ recomputed: ids.length, drifted });
    });
  },
});
