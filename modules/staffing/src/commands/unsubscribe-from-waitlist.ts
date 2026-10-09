/** staffing.UnsubscribeFromWaitlist (14 §3.4): one click from any email; the email is kept only as its HMAC. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isAnonymous, isPractitioner } from '../domain/authz';
import { unsubscribe } from '../infra/waitlist-repo';

export const UnsubscribeFromWaitlist = defineCommand({
  name: 'staffing.UnsubscribeFromWaitlist',
  input: z.object({ subscriptionId: z.uuid() }),
  output: z.object({ unsubscribed: z.boolean() }),
  consequential: false,
  authorize: either(isAnonymous, isPractitioner),
  // Idempotent: a second click answers the same page ("You're off the list").
  handler: async (ctx, input) => ctx.asWriter('staffing', async (w) => ok({ unsubscribed: await unsubscribe(w, input.subscriptionId, ctx.now) })),
});
