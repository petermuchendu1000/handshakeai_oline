/**
 * comms.RunScheduledNotifications (job `comms.run_scheduled_notifications`, 22 §3.6): due nudges re-check their
 * condition at fire time (COM-15) and are sent through Notify with dedupe key `<type>:<subject>:<due_at>`, then fired
 * (or moved to the next due date when they repeat), or cancelled when the condition is false.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { cancelScheduled, dueScheduled, markFired } from '../infra/scheduled-repo';
import { isCommsSystem } from './authorize';
import { notifyCore } from './notify-core';

export const RUN_SCHEDULED_JOB = 'comms.run_scheduled_notifications';

export const RunScheduledNotifications = defineCommand({
  name: 'comms.RunScheduledNotifications',
  input: z.object({ batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ fired: z.number().int(), cancelled: z.number().int(), errors: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, RUN_SCHEDULED_JOB),
  handler: async (ctx, input) => {
    // `dueScheduled` claims the batch with `for update … skip locked`, and FOR UPDATE needs UPDATE on the table.
    // The job runs as a system actor on `app_system`, which holds UPDATE on nothing, so reading it through
    // `ctx.tx` raised 42501 and the job failed on every run. The claim is taken as the writer; the lock then
    // holds for the rest of this transaction, which is exactly as long as the rows are being processed.
    const due = await ctx.asWriter('comms', (w) => dueScheduled(w, input.batchSize));
    let fired = 0;
    let cancelled = 0;
    let errors = 0;
    for (const s of due) {
      const r = await notifyCore(ctx, { typeKey: s.typeKey, event: null, scheduled: { subjectType: s.subjectType, subjectId: s.subjectId, recipientUserId: s.recipientUserId, dedupeKey: `${s.typeKey}:${s.subjectId}:${s.dueAt.toISOString()}` } });
      if (!r.ok) {
        errors += 1;
        continue;
      }
      await ctx.asWriter('comms', async (w) => {
        if (r.value.skipped === 'condition_no_longer_true' || r.value.skipped === 'condition_false') {
          await cancelScheduled(w, s.id);
          cancelled += 1;
          return;
        }
        const next = s.repeatEverySeconds ? new Date(s.dueAt.getTime() + s.repeatEverySeconds * 1000).toISOString() : null;
        await markFired(w, s.id, r.value.messageIds[0] ?? null, next);
        fired += 1;
      });
    }
    return ok({ fired, cancelled, errors });
  },
});
