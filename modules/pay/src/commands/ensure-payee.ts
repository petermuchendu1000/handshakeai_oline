/**
 * pay.EnsurePayee (17 §3.11, §5.1): the payee row from 11's pay country and the rail table's contracting entity. Pay
 * never waits for it; without a declared country the command is a no-op and the payee is created on the next accrual.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getPayee } from '../infra/payees';
import { ensurePayeeFor, payCountryOf } from './_payees';
import { guarded } from './_shared';

const uuid = z.uuid();
export const ENSURE_PAYEE_JOB = 'pay.ensure_payee';

export const EnsurePayee = defineCommand({
  name: 'pay.EnsurePayee',
  input: z.object({ practitionerId: uuid, contractCurrency: z.string().regex(/^[A-Z]{3}$/).optional() }),
  output: z.object({ payeeId: uuid.nullable(), created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, ENSURE_PAYEE_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ payeeId: string | null; created: boolean }>(async () => {
      const existing = await getPayee(ctx.tx, input.practitionerId);
      if (existing) return ok({ payeeId: existing.id, created: false });
      const country = await payCountryOf(ctx, input.practitionerId);
      return ctx.asWriter('pay', async (w) => {
        const id = await ensurePayeeFor(w, input.practitionerId, input.contractCurrency ?? 'GBP', country);
        return ok({ payeeId: id, created: id !== null });
      });
    }),
});
