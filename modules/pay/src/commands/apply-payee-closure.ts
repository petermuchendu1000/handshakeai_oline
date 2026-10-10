/**
 * pay.ApplyPayeeClosure (17 §4.15, §5.4): account-deletion lifecycle from 10 — `scheduled` puts the payee
 * `closure_pending` (minimum payout off, final pay planned), `cancelled` returns it to `active`, `completed` removes
 * the payout methods (the pseudonymous payee id is kept for the books).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { getPayee, methodsOf, setPayeeStatus, updateMethod } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const APPLY_PAYEE_CLOSURE_JOB = 'pay.apply_payee_closure';

export const ApplyPayeeClosure = defineCommand({
  name: 'pay.ApplyPayeeClosure',
  input: z.object({ practitionerId: uuid, action: z.enum(['scheduled', 'cancelled', 'completed']), accountClosureRef: uuid.nullable().default(null) }),
  output: z.object({ practitionerId: uuid, status: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, APPLY_PAYEE_CLOSURE_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ practitionerId: string; status: string }>(async () => {
      const payee = await getPayee(ctx.tx, input.practitionerId);
      if (!payee) return ok({ practitionerId: input.practitionerId, status: 'none' });
      return ctx.asWriter('pay', async (w) => {
        if (input.action === 'scheduled' && payee.status === 'active') {
          await setPayeeStatus(w, input.practitionerId, 'closure_pending', { closureRequestedAt: ctx.now, accountClosureRef: input.accountClosureRef });
          return ok({ practitionerId: input.practitionerId, status: 'closure_pending' });
        }
        if (input.action === 'cancelled' && payee.status === 'closure_pending') {
          await setPayeeStatus(w, input.practitionerId, 'active', {});
          return ok({ practitionerId: input.practitionerId, status: 'active' });
        }
        if (input.action === 'completed') {
          for (const m of (await methodsOf(w, [input.practitionerId])).filter((x) => x.status !== 'removed')) await updateMethod(w, m.id, { status: 'removed', removed_at: ctx.now });
          return ok({ practitionerId: input.practitionerId, status: payee.status });
        }
        return ok({ practitionerId: input.practitionerId, status: payee.status });
      });
    }),
});
