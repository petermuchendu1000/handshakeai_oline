/** comms.MarkNotificationRead (22 §3.3; E-55): the owner marks one item read; action-needed items stay pinned. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { markRead } from '../infra/messages-repo';
import { isSignedIn } from './authorize';

export const MarkNotificationRead = defineCommand({
  name: 'comms.MarkNotificationRead',
  input: z.object({ notificationId: z.uuid() }),
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  errors: [COMMS_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      const r = await markRead(w, input.notificationId, ctx.actor.userId as string);
      if (r === 'missing') return fail(COMMS_ERRORS.notFound);
      return ok({ changed: r === 'read' });
    }),
});
