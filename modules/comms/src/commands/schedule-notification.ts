/**
 * comms.ScheduleNotification (22 §3.6, §5.1): one pending nudge per type and subject; the condition is re-checked
 * at fire time (COM-15). System only.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { typeByKey } from '../infra/catalogue-repo';
import { cancelScheduledForEvent, insertScheduled } from '../infra/scheduled-repo';
import { isCommsSystem } from './authorize';

export const ScheduleNotification = defineCommand({
  name: 'comms.ScheduleNotification',
  input: z.object({
    typeKey: z.string(),
    recipientUserId: z.uuid(),
    subject: z.object({ type: z.string().min(1), id: z.uuid() }),
    dueAt: z.string(),
    conditionQuery: z.string().regex(/^[a-z]+\.[A-Z][A-Za-z]+$/),
    cancelOnEvents: z.array(z.string()).default([]),
    repeatEverySeconds: z.number().int().positive().nullable().default(null),
  }),
  output: z.object({ scheduledId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const type = await typeByKey(ctx.tx, input.typeKey);
    if (type === null) return fail({ ...COMMS_ERRORS.notFound, details: { typeKey: input.typeKey } });
    const id = await ctx.asWriter('comms', (w) =>
      insertScheduled(w, { typeId: type.id, recipientUserId: input.recipientUserId, subjectType: input.subject.type, subjectId: input.subject.id, conditionQuery: input.conditionQuery, dueAt: input.dueAt, repeatEverySeconds: input.repeatEverySeconds, cancelOnEvents: input.cancelOnEvents }),
    );
    return ok({ scheduledId: id });
  },
});

/** A cancelling event (`cancelOnEvents`) cancels the pending nudges of its subject (22 §3.6). System only. */
export const CancelScheduledNotifications = defineCommand({
  name: 'comms.CancelScheduledNotifications',
  input: z.object({ eventType: z.string().min(1), subjectIds: z.array(z.uuid()).max(20) }),
  output: z.object({ cancelled: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => ctx.asWriter('comms', async (w) => ok({ cancelled: await cancelScheduledForEvent(w, input.eventType, input.subjectIds) })),
});
