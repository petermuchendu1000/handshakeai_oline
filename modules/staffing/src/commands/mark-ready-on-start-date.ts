/** staffing.MarkReadyOnStartDate, job `staffing.mark_ready_on_start_date` (hourly, 14 §4.8): onboarded placements whose start date arrived. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { placementsWhere } from '../infra/placements-repo';
import { markReadyIfDue } from './_ready';

export const MarkReadyOnStartDate = defineCommand({
  name: 'staffing.MarkReadyOnStartDate',
  input: z.object({}),
  output: z.object({ ready: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    let ready = 0;
    for (const p of await placementsWhere(ctx.tx, { statuses: ['onboarding'] })) {
      const r = await markReadyIfDue(ctx, p.id);
      if (!r.ok) return r;
      if (r.value.ready) ready += 1;
    }
    return ok({ ready });
  },
});
