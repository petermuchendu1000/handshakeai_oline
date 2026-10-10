/**
 * pay.SnapshotFxRates (job `pay.snapshot_fx_rates`; 17 §2.2.5, §8): records the day's ECB reference rates (fetched by
 * the flow's FX port) so statements and reporting have a reference pair. The provider's actual FX on a payout is
 * stored on the attempt separately (R-153).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { guarded } from './_shared';

export const SNAPSHOT_FX_JOB = 'pay.snapshot_fx_rates';

export const SnapshotFxRates = defineCommand({
  name: 'pay.SnapshotFxRates',
  input: z.object({ fetchedAt: z.string(), rates: z.array(z.object({ base: z.string().regex(/^[A-Z]{3}$/), quote: z.string().regex(/^[A-Z]{3}$/), rate: z.string().regex(/^\d+(\.\d+)?$/) })).max(500) }),
  output: z.object({ inserted: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, SNAPSHOT_FX_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ inserted: number }>(async () =>
      ctx.asWriter('pay', async (w) => {
        let inserted = 0;
        for (const r of input.rates) {
          if (r.base === r.quote) continue;
          const rows = await q(w)<{ id: string }[]>`insert into pay.fx_rates (base_currency, quote_currency, rate, source, fetched_at) values (${r.base}, ${r.quote}, ${r.rate}, 'ecb_reference', ${input.fetchedAt}) returning id`;
          if (rows[0]) inserted++;
        }
        return ok({ inserted });
      }),
    ),
});
