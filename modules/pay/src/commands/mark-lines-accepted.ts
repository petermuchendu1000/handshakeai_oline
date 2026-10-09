/**
 * pay.MarkLinesAccepted (17 §3.1, §4.1 item 6, §5.1): `submitted` lines become accepted (JE 2010→2020); held lines
 * record acceptance without an entry. Sources: `quality.submission.accepted`, a `quality.challenge.decided` that
 * overturns rework, `work.brief.voided` (time paid), or the pending-days limit under `on_acceptance`. Idempotent by
 * `accept:<line>:<cause>`; lines already accepted are skipped.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { getLines, linesByBrief, type LineRow } from '../infra/lines';
import { appendLineEvent, emitAccepted, guarded, lineForEvent } from './_shared';

const uuid = z.uuid();

export const MarkLinesAccepted = defineCommand({
  name: 'pay.MarkLinesAccepted',
  input: z.object({ lineIds: z.array(uuid).max(500).default([]), briefId: uuid.nullable().default(null), causeEventId: uuid }),
  output: z.object({ accepted: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const lines: LineRow[] = [...(await getLines(ctx.tx, input.lineIds)), ...(input.briefId ? await linesByBrief(ctx.tx, input.briefId) : [])];
      const todo = lines.filter((l) => l.status === 'submitted' || (l.status === 'held' && !l.isAccepted));
      return ctx.asWriter('pay', async (w) => {
        let n = 0;
        for (const l of todo) {
          const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'accepted', idempotencyKey: `accept:${l.id}:${input.causeEventId}`, causeEventId: input.causeEventId });
          if (!r.ok) return r;
          if (r.value.skipped) continue;
          n += 1;
          if (r.value.to === 'accepted') {
            const e = await emitAccepted(ctx, l);
            if (!e.ok) return e;
          }
        }
        return ok({ accepted: n });
      });
    }),
});
