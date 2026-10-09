/** staffing.ExpireOffers, job `staffing.expire_offers` (every 15 minutes, 14 §7): ExpireOffer for each due offer. */
import { defineCommand, executeCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { dueOffers } from '../infra/offers-repo';
import { envOf } from './_env';
import { ExpireOffer } from './expire-offer';

export const ExpireOffers = defineCommand({
  name: 'staffing.ExpireOffers',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ expired: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    let expired = 0;
    for (const o of await dueOffers(ctx.tx, ctx.now, input.batchSize)) {
      const r = await executeCommand(ExpireOffer, envOf(ctx), { offerId: o.id });
      if (r.ok) expired += 1;
    }
    return ok({ expired });
  },
});
