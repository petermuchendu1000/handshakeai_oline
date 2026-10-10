/**
 * pay.FreezeRecentPayoutMethods / pay.ResumePayoutMethods (17 §4.6, §5.4; R-043): a protective lock from 25 freezes
 * payout methods changed within `pay.method_change_hold_hours`; releasing the lock clears the freeze. Payouts to a
 * frozen method wait (the DB `assert_payout_sendable` refuses). Idempotent per lock.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { guarded, numberParam } from './_shared';

const uuid = z.uuid();
export const FREEZE_METHODS_JOB = 'pay.freeze_recent_payout_methods';
export const RESUME_METHODS_JOB = 'pay.resume_payout_methods';

export const FreezeRecentPayoutMethods = defineCommand({
  name: 'pay.FreezeRecentPayoutMethods',
  input: z.object({ practitionerId: uuid, lockId: uuid }),
  output: z.object({ frozen: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, FREEZE_METHODS_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ frozen: number }>(async () => {
      const hold = await numberParam(ctx, 'pay.method_change_hold_hours');
      if (!hold.ok) return hold;
      const cutoff = new Date(Date.parse(ctx.now) - hold.value * 3_600_000).toISOString();
      return ctx.asWriter('pay', async (w) => {
        const rows = await q(w)<{ id: string }[]>`update pay.payout_methods set frozen_by_lock_id = ${input.lockId}
          where practitioner_id = ${input.practitionerId} and status <> 'removed' and frozen_by_lock_id is null and changed_at >= ${cutoff} returning id`;
        return ok({ frozen: rows.length });
      });
    }),
});

export const ResumePayoutMethods = defineCommand({
  name: 'pay.ResumePayoutMethods',
  input: z.object({ practitionerId: uuid, lockId: uuid }),
  output: z.object({ resumed: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RESUME_METHODS_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ resumed: number }>(async () =>
      ctx.asWriter('pay', async (w) => {
        const rows = await q(w)<{ id: string }[]>`update pay.payout_methods set frozen_by_lock_id = null where practitioner_id = ${input.practitionerId} and frozen_by_lock_id = ${input.lockId} returning id`;
        return ok({ resumed: rows.length });
      }),
    ),
});
