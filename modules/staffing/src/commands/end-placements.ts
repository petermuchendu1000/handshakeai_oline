/**
 * staffing.EndPlacements, job `staffing.end_placements` (hourly, 14 §7): EndPlacement for every placement past its
 * end date; hours-reduction notices whose date passed become effective (the placement continues).
 */
import { defineCommand, executeCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { noticesWhere, setNoticeStatus, stopClock } from '../infra/endings-repo';
import { placementsWhere, findPlacement } from '../infra/placements-repo';
import { envOf } from './_env';
import { EndPlacement } from './end-placement';
import { todayIn } from './_shared';

export const EndPlacements = defineCommand({
  name: 'staffing.EndPlacements',
  input: z.object({}),
  output: z.object({ ended: z.number().int(), reductionsEffective: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    let ended = 0;
    for (const p of await placementsWhere(ctx.tx, { statuses: ['ending'] })) {
      const r = await executeCommand(EndPlacement, envOf(ctx), { placementId: p.id });
      if (r.ok && r.value.ended) ended += 1;
    }
    let reductionsEffective = 0;
    for (const n of (await noticesWhere(ctx.tx, { statuses: ['issued'] })).filter((x) => x.kind === 'hours_reduction')) {
      const p = await findPlacement(ctx.tx, n.placementId);
      if (!p || !(n.endOn < todayIn(ctx, p.timeZone))) continue;
      await ctx.asWriter('staffing', async (w) => {
        await setNoticeStatus(w, n.id, ['issued'], 'effective');
        if (n.slaClockId) await stopClock(w, n.slaClockId, 'met', ctx.actor.correlationId);
      });
      reductionsEffective += 1;
    }
    return ok({ ended, reductionsEffective });
  },
});
