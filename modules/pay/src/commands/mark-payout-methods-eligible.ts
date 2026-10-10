/**
 * pay.MarkPayoutMethodsEligible (job `pay.mark_payout_methods_eligible`, hourly; 17 §4.13): ready methods whose change
 * hold has just passed become usable; emits `pay.payout_method.ready` for 14's onboarding step and to resolve the
 * needs-attention notice (R-045).
 */
import { PayPayoutMethodReady } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { guarded } from './_shared';

export const MARK_METHODS_ELIGIBLE_JOB = 'pay.mark_payout_methods_eligible';

export const MarkPayoutMethodsEligible = defineCommand({
  name: 'pay.MarkPayoutMethodsEligible',
  input: z.object({}),
  output: z.object({ ready: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, MARK_METHODS_ELIGIBLE_JOB) || isSystem(actor),
  handler: (ctx) =>
    guarded<{ ready: number }>(async () => {
      const rows = await q(ctx.tx)<{ id: string; practitioner_id: string }[]>`
        select id, practitioner_id from pay.payout_methods where status = 'ready' and frozen_by_lock_id is null and eligible_from_at <= ${ctx.now}::timestamptz
          and eligible_from_at > ${ctx.now}::timestamptz - interval '2 hours'`;
      return ctx.asWriter('pay', async () => {
        for (const m of rows) { const e = await ctx.emit(PayPayoutMethodReady, { payout_method_id: formatTypedId('pom', m.id), practitioner_id: m.practitioner_id }, { aggregateId: m.id, subjectPractitionerId: m.practitioner_id }); if (!e.ok) return e; }
        return ok({ ready: rows.length });
      });
    }),
});
