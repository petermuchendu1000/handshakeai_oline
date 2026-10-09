/** staffing.SuppressWaitlistSubscription (14 §3.4, §5.4 `onBounce`): a bounce or complaint stops further sends. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { suppressByHmac } from '../infra/waitlist-repo';

export const SuppressWaitlistSubscription = defineCommand({
  name: 'staffing.SuppressWaitlistSubscription',
  input: z.object({ emailHmac: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ suppressed: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => ctx.asWriter('staffing', async (w) => ok({ suppressed: await suppressByHmac(w, input.emailHmac) })),
});
