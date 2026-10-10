/**
 * pay.MarkSnapshotStale (17 §4.14, §5.4; A-20): on `ops.commitment.parameter_changed` the published method's
 * parameter snapshot is stale — A-20 shows "re-publish required" and M-10 renders values from 25 (the source of
 * truth), so copy never shows a wrong number. The flag is derived (snapshot version vs live), so this is a no-op
 * marker command that records the fact for audit; GetPublicPaySheet / GetRateTables compute staleness live.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { guarded } from './_shared';

export const MarkSnapshotStale = defineCommand({
  name: 'pay.MarkSnapshotStale',
  input: z.object({ parameterKey: z.string().min(1).max(120) }),
  output: z.object({ noted: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ noted: boolean }>(async () =>
      ctx.asWriter('pay', async () => {
        await ctx.recordAudit({ action: 'config_change', objectType: 'rate_method_snapshot', objectId: null, details: { parameter_key: input.parameterKey } });
        return ok({ noted: true });
      }),
    ),
});
