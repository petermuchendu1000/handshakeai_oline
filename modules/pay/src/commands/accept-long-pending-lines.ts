/**
 * pay.AcceptLongPendingLines (job `pay.accept_long_pending`; 17 §10.2): under `on_acceptance` a submitted line is
 * accepted after `pay.submitted_time_max_pending_days` (C1: time is paid). No-op under `on_submission`.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { linesWhere } from '../infra/lines';
import { appendLineEvent, emitAccepted, guarded, lineForEvent, numberParam } from './_shared';

export const ACCEPT_LONG_PENDING_JOB = 'pay.accept_long_pending';

export const AcceptLongPendingLines = defineCommand({
  name: 'pay.AcceptLongPendingLines',
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(200) }),
  output: z.object({ accepted: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, ACCEPT_LONG_PENDING_JOB),
  handler: (ctx, input) =>
    guarded(async () => {
      const days = await numberParam(ctx, 'pay.submitted_time_max_pending_days');
      if (!days.ok) return days;
      const lines = await linesWhere(ctx.tx, `s.status = 'submitted' and l.recorded_at <= $1::timestamptz - make_interval(days => $2::int) order by l.recorded_at limit $3`, [ctx.now, days.value, input.batchSize]);
      return ctx.asWriter('pay', async (w) => {
        let n = 0;
        for (const l of lines) {
          const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'accepted', idempotencyKey: `accept:${l.id}:pending_limit` });
          if (!r.ok) return r;
          if (!r.value.skipped) {
            n += 1;
            const e = await emitAccepted(ctx, l);
            if (!e.ok) return e;
          }
        }
        return ok({ accepted: n });
      });
    }),
});
