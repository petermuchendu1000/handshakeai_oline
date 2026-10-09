/**
 * comms.RecordMessageClick (22 §4.3: first-party click only): the target page loaded with `?m=<MSG ref>` by its
 * recipient → a `clicked` delivery event and `first_clicked_at`. No pixels, no provider tracking (C9, C15).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { insertDelivery, recordFirstClick } from '../infra/messages-repo';
import { isSignedIn } from './authorize';

export const RecordMessageClick = defineCommand({
  name: 'comms.RecordMessageClick',
  input: z.object({ ref: z.string().regex(/^MSG-[0-9A-HJKMNP-TV-Z]{6}$/) }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: isSignedIn,
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      const id = await recordFirstClick(w, input.ref, ctx.actor.userId as string);
      if (id === null) return ok({ recorded: false });
      await insertDelivery(w, { messageId: id, event: 'clicked', provider: 'first_party', occurredAt: ctx.now });
      return ok({ recorded: true });
    }),
});
