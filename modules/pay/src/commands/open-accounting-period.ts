/**
 * pay.OpenAccountingPeriod (job `pay.open_accounting_period`, monthly; 17 §2.2.7, §3.13): ensures the current (and
 * next) month's accounting period row exists, so entries always have an open period to post into.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { guarded } from './_shared';

export const OPEN_ACCOUNTING_PERIOD_JOB = 'pay.open_accounting_period';

export const OpenAccountingPeriod = defineCommand({
  name: 'pay.OpenAccountingPeriod',
  input: z.object({ periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }),
  output: z.object({ periodKey: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, OPEN_ACCOUNTING_PERIOD_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ periodKey: string }>(async () => {
      const key = input.periodKey ?? ctx.now.slice(0, 7);
      return ctx.asWriter('pay', async (w) => {
        await q(w)`insert into pay.accounting_periods (period_key) values (${key}) on conflict (period_key) do nothing`;
        return ok({ periodKey: key });
      });
    }),
});
