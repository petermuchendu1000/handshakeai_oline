/** comms.MarkAllNotificationsRead (22 §3.3; COM-10): every unread item of the host except Action needed. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { markAllRead } from '../infra/messages-repo';
import { hostOf, isSignedIn } from './authorize';

export const MarkAllNotificationsRead = defineCommand({
  name: 'comms.MarkAllNotificationsRead',
  input: z.object({ group: z.enum(['pay', 'standing', 'engagements', 'other']).nullable().default(null) }),
  output: z.object({ marked: z.number().int() }),
  consequential: false,
  authorize: isSignedIn,
  handler: async (ctx, input) => ctx.asWriter('comms', async (w) => ok({ marked: await markAllRead(w, ctx.actor.userId as string, hostOf(ctx.actor), input.group) })),
});
