/** quality.CancelPilotRound (16 §5.1, §3.9; A-07, L-10; delivery lead or system on a paused/stopped project): time already worked stays paid. */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isDeliveryLead, staffCan } from '../infra/access';
import { pilotById, setPilotStatus } from '../infra/pilots';
import { guarded } from '../infra/sql';
import { qfail } from './common';

export const CancelPilotRound = defineCommand({
  name: 'quality.CancelPilotRound',
  input: z.object({ pilotRoundId: z.uuid() }),
  output: z.object({ pilotRoundId: z.uuid(), status: z.literal('cancelled') }),
  consequential: false,
  authorize: (a) => isSystem(a) || isDeliveryLead(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const p = await pilotById(w, input.pilotRoundId, true);
      if (!p) return qfail('notFound');
      if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'quality:read', p.labOrgId))) return qfail('notFound');
      return guarded(w, async (sql) => ((await setPilotStatus(sql, p.id, ['planned', 'in_progress'], 'cancelled')) ? ok({ pilotRoundId: p.id, status: 'cancelled' as const }) : qfail('invalidTransition')));
    }),
});
