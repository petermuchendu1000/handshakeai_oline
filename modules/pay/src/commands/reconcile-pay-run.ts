/**
 * pay.ReconcilePayRun (17 §4.12; A-16): once every attempt of a sent run is final (paid/failed/returned) and matched
 * to a provider row, the run settles. `pay.pay_run.settled`.
 */
import { PayPayRunSettled } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { getRun, itemsOfRun, setRunStatus } from '../infra/runs';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const RECONCILE_PAY_RUN_JOB = 'pay.reconcile_pay_runs';

export const ReconcilePayRun = defineCommand({
  name: 'pay.ReconcilePayRun',
  input: z.object({ payRunId: uuid }),
  output: z.object({ payRunId: uuid, settled: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECONCILE_PAY_RUN_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ payRunId: string; settled: boolean }>(async () => {
      const run = await getRun(ctx.tx, input.payRunId);
      if (!run) return payFail('notFound');
      if (run.status !== 'sent' && run.status !== 'partially_failed') return ok({ payRunId: run.id, settled: false });
      const items = await itemsOfRun(ctx.tx, run.id);
      const live = items.filter((i) => i.status !== 'excluded');
      if (live.some((i) => ['included', 'sending', 'in_transit'].includes(i.status))) return ok({ payRunId: run.id, settled: false });
      // Every paid/returned attempt is matched to a provider row.
      const unmatched = await q(ctx.tx)<{ n: number }[]>`
        select count(*)::int as n from pay.payout_attempts a join pay.pay_run_items i on i.id = a.pay_run_item_id
         where i.pay_run_id = ${run.id} and a.status in ('paid','returned')
           and not exists (select 1 from pay.reconciliation_matches m where m.payout_attempt_id = a.id)`;
      if ((unmatched[0]?.n ?? 0) > 0) return ok({ payRunId: run.id, settled: false });
      return ctx.asWriter('pay', async (w) => {
        await setRunStatus(w, run.id, 'settled', { settled_at: ctx.now });
        const e = await ctx.emit(PayPayRunSettled, { pay_run_id: formatTypedId('run', run.id) }, { aggregateId: run.id });
        if (!e.ok) return e;
        return ok({ payRunId: run.id, settled: true });
      });
    }),
});
