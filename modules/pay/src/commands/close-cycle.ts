/**
 * pay.CloseCycle (job `pay.close_cycle`, every 5 minutes, critical; 17 §3.2, §4.3): closes the open cycle once its
 * cutoff has passed and opens the next in the same transaction, so lines accrued after cutoff land in it;
 * `pay.cycle.closed` starts the PayRunWorkflow.
 */
import { PayCycleClosed } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { cycleForCutoff, WEEKDAYS_ONLY } from '../domain/schedule';
import { q } from '../infra/db';
import { guarded } from './_shared';
import { scheduleParameters } from './_schedule';
import { scheduleVersionId } from './open-cycles';

export const CLOSE_CYCLE_JOB = 'pay.close_cycle';

export const CloseCycle = defineCommand({
  name: 'pay.CloseCycle',
  input: z.object({}),
  output: z.object({ closedCycleId: z.uuid().nullable(), openedCycleId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, CLOSE_CYCLE_JOB) || isSystem(actor),
  handler: (ctx) =>
    guarded<{ closedCycleId: string | null; openedCycleId: string | null }>(async () => {
      const due = await q(ctx.tx)<{ id: string; cutoff_at: Date; scheduled_pay_on: Date }[]>`select id, cutoff_at, scheduled_pay_on from pay.pay_cycles where status = 'open' and cutoff_at <= now()`;
      const c = due[0];
      if (!c) return ok({ closedCycleId: null, openedCycleId: null });
      const p = await scheduleParameters(ctx);
      if (!p.ok) return p;
      const step = (p.value.cadence === 'weekly' ? 7 : 14) * 86_400_000;
      let nextCutoff = c.cutoff_at.getTime() + step;
      while (nextCutoff <= Date.parse(ctx.now)) nextCutoff += step;
      const next = cycleForCutoff(nextCutoff, p.value, WEEKDAYS_ONLY);
      const versionId = await scheduleVersionId(ctx.tx);
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.pay_cycles set status = 'closed', closed_at = now() where id = ${c.id} and status = 'open'`;
        const rows = await q(w)<{ id: string }[]>`
          insert into pay.pay_cycles (cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id)
          values (${p.value.cadence}, ${c.cutoff_at}, ${next.cutoffAt}, ${next.scheduledPayOn}, ${next.sendNotBeforeAt}, ${versionId}) returning id`;
        const e = await ctx.emit(PayCycleClosed, { cycle_id: formatTypedId('cyc', c.id), scheduled_pay_on: c.scheduled_pay_on.toISOString().slice(0, 10) }, { aggregateId: c.id });
        if (!e.ok) return e;
        return ok({ closedCycleId: c.id, openedCycleId: rows[0]?.id ?? null });
      });
    }),
});
