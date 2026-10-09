/**
 * `standing.watch_remedies` (18 §3.5, §7, hourly): remedies whose owning module confirms through its consumer receipt
 * rather than an event (`remove_review_from_record` in 16, `restore_engagement_access` in 14) are marked fulfilled
 * when that consumer processed `standing.appeal.decided`; ordered remedies past `due_on` become `failed` (alert to the
 * appeals lead, A-01 breach count).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { remediesOpen, setRemedyStatus } from '../infra/case-repo';

export const WATCH_REMEDIES_JOB = 'standing.watch_remedies';

const RECEIPT_CONFIRMED: Readonly<Record<string, string>> = {
  remove_review_from_record: 'quality.on_appeal_decided',
  restore_engagement_access: 'staffing.on_appeal_decided',
};

export const WatchRemedies = defineCommand({
  name: 'standing.WatchRemedies',
  consequential: false,
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(500) }),
  output: z.object({ fulfilled: z.number().int(), failed: z.number().int() }),
  authorize: (actor) => isSystem(actor, WATCH_REMEDIES_JOB),
  handler: async (ctx, input) => {
    const open = (await remediesOpen(ctx.tx, input.batchSize)).filter((r) => r.status === 'ordered');
    let fulfilled = 0;
    let failed = 0;
    const today = ctx.now.slice(0, 10);
    for (const r of open) {
      const consumer = RECEIPT_CONFIRMED[r.effect_type];
      if (consumer) {
        const rows = await sqlOf(ctx.tx)<{ event_id: string }[]>`
          select c.event_id from platform.consumer_receipts c join platform.outbox_events e on e.id = c.event_id
           join standing.appeal_decisions d on d.appeal_id = e.aggregate_id
           where e.type = 'standing.appeal.decided' and d.id = ${r.appeal_decision_id} and c.consumer = ${consumer} and c.status = 'processed' limit 1`;
        if (rows[0]) {
          if (await ctx.asWriter('standing', (w) => setRemedyStatus(w, r.id, 'ordered', 'fulfilled', rows[0]?.event_id ?? null))) fulfilled += 1;
          continue;
        }
      }
      if (r.due_on && r.due_on < today) {
        if (await ctx.asWriter('standing', (w) => setRemedyStatus(w, r.id, 'ordered', 'failed'))) failed += 1;
      }
    }
    return ok({ fulfilled, failed });
  },
});
