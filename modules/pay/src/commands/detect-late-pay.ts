/**
 * pay.DetectLatePay (job `pay.detect_late_pay`, end of each scheduled_pay_on and daily; 17 §4.7; C5, D-28): a run
 * whose pay date has passed with items not yet sent is marked `late`, and one incident is opened per unsent item
 * (cause `our_processing`, compensable). `pay.pay_run.late`; `openLateIncident` emits `pay.late_pay.detected`.
 */
import { PayPayRunLate } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { lateCauseOf } from '../domain/runs';
import { itemsOfRun, runsWhere, setRunStatus } from '../infra/runs';
import { guarded } from './_shared';
import { lateParameterSnapshot, openLateIncident } from './_late';

export const DETECT_LATE_PAY_JOB = 'pay.detect_late_pay';

export const DetectLatePay = defineCommand({
  name: 'pay.DetectLatePay',
  input: z.object({}),
  output: z.object({ runsLate: z.number().int(), incidents: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, DETECT_LATE_PAY_JOB) || isSystem(actor),
  handler: (ctx) =>
    guarded<{ runsLate: number; incidents: number }>(async () => {
      const today = ctx.now.slice(0, 10);
      const runs = await runsWhere(ctx.tx, "scheduled_pay_on < $1::date and status in ('approved','sending','partially_failed','late')", [today]);
      const snapshot = await lateParameterSnapshot(ctx);
      let runsLate = 0;
      let incidents = 0;
      return ctx.asWriter('pay', async (w) => {
        for (const run of runs) {
          const items = await itemsOfRun(w, run.id);
          const unsent = items.filter((i) => ['included', 'sending'].includes(i.status));
          if (unsent.length === 0) continue;
          if (run.status !== 'late') {
            await setRunStatus(w, run.id, 'late', { was_late: true, late_business_days: 1 });
            runsLate++;
          }
          for (const item of unsent) {
            const funding = (run.funding as { covered?: boolean | null }[]).some((f) => f.covered !== true);
            const r = await openLateIncident(ctx, w, { practitionerId: item.practitionerId, subjectType: 'pay_run_item', payRunItemId: item.id, holdId: null, scheduledPayOn: run.scheduledPayOn, affectedAmountMinor: item.netMinor, currency: item.currency, cause: funding ? 'funding_shortfall' : lateCauseOf(null), snapshot });
            if (!r.ok) return r;
            if (r.value.incidentId) incidents++;
          }
          const e = await ctx.emit(PayPayRunLate, { pay_run_id: formatTypedId('run', run.id), unsent_count: unsent.length, cause: 'unsent_by_pay_date' }, { aggregateId: run.id });
          if (!e.ok) return e;
        }
        return ok({ runsLate, incidents });
      });
    }),
});
