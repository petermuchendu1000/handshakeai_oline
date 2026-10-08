/**
 * platform.RecordConsumerFailure (26 §4.1 step 7): after a subscriber transaction rolled back, DeliverEvent
 * records `failing` with attempts + 1 in a separate short transaction. System actor only.
 * [decided in build: the step is named in 26 §4.1; no command name is given.]
 */
import { defineCommand, isSystem, ok, type DomainEvent } from '@pantheons/kernel';
import { z } from 'zod';
import { recordConsumerFailure } from '../infra/delivery';

export const RecordConsumerFailure = defineCommand({
  name: 'platform.RecordConsumerFailure',
  input: z.object({
    consumer: z.string().regex(/^[a-z_]+\.[a-z_.]+$/),
    event: z.object({ id: z.uuid(), aggregate: z.object({ type: z.string(), id: z.uuid(), seq: z.number().int().min(1) }) }).passthrough(),
    errorCode: z.string().min(1).max(80),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    await ctx.asWriter('platform', (w) => recordConsumerFailure(w, { consumer: input.consumer, event: input.event as unknown as DomainEvent, errorCode: input.errorCode }));
    return ok();
  },
});
