/** quality.CancelCalibrationRound (16 §5.1, §3.8; system on `staffing.placement.ended`): open rounds end; time already worked stays paid (C1). */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { openRoundsWhere, roundById, setRoundStatus } from '../infra/gold';
import { guarded } from '../infra/sql';

export const CancelCalibrationRound = defineCommand({
  name: 'quality.CancelCalibrationRound',
  input: z.union([z.object({ roundId: z.uuid() }), z.object({ practitionerId: z.uuid(), engagementId: z.uuid() })]),
  output: z.object({ cancelled: z.number().int() }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const rounds = 'roundId' in input ? [await roundById(w, input.roundId, true)].filter((r) => r !== null) : await openRoundsWhere(w, input.practitionerId, input.engagementId);
      return guarded(w, async (sql) => {
        let n = 0;
        for (const r of rounds) if (r && (await setRoundStatus(sql, r.id, ['issued', 'in_progress'], 'cancelled'))) n += 1;
        return ok({ cancelled: n });
      });
    }),
});
