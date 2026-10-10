/**
 * pay.OpenCycles (job `pay.open_cycles`, daily; 17 §3.2, §7; D-25): keeps the current cycle open. [decided in build]
 * `pay_cycles` allows one open cycle and no overlap, so later cycles are not stored ahead: the published schedule (six
 * cycles, A-16 strip, M-10) is computed from the same parameters, and `CloseCycle` opens the next one at cutoff.
 * Pay dates on a non-business day move to the previous business day (weekends; holidays once 26 exposes the
 * contracting entity's calendar to pay).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { cyclesToOpen, WEEKDAYS_ONLY } from '../domain/schedule';
import { q } from '../infra/db';
import { guarded } from './_shared';
import { scheduleParameters } from './_schedule';

export const OPEN_CYCLES_JOB = 'pay.open_cycles';

export async function scheduleVersionId(tx: Parameters<typeof q>[0], now: string): Promise<string> {
  const rows = await q(tx)<{ id: string }[]>`
    select v.id from platform.config_parameter_versions v join platform.config_parameters p on p.id = v.parameter_id
     where p.key = 'pay.cycle_cadence' and v.effective_from <= ${now}::timestamptz order by v.effective_from desc, v.version_no desc limit 1`;
  return rows[0]?.id ?? '00000000-0000-0000-0000-000000000000';
}

export const OpenCycles = defineCommand({
  name: 'pay.OpenCycles',
  input: z.object({}),
  output: z.object({ openCycleId: z.uuid().nullable(), created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, OPEN_CYCLES_JOB) || isSystem(actor),
  handler: (ctx) =>
    guarded(async () => {
      const open = await q(ctx.tx)<{ id: string }[]>`select id from pay.pay_cycles where status = 'open'`;
      if (open[0]) return ok({ openCycleId: open[0].id, created: false });
      const p = await scheduleParameters(ctx);
      if (!p.ok) return p;
      const last = await q(ctx.tx)<{ cutoff_at: Date }[]>`select max(cutoff_at) as cutoff_at from pay.pay_cycles`;
      const lastCutoff = last[0]?.cutoff_at ? last[0].cutoff_at.toISOString() : null;
      let specs = cyclesToOpen(ctx.now, lastCutoff, 0, { ...p.value, horizon: 1 }, WEEKDAYS_ONLY);
      // A gap since the last cycle: the open cycle starts at the last cutoff and ends at the next cutoff after now.
      const next = specs.find((s) => Date.parse(s.cutoffAt) > Date.parse(ctx.now)) ?? specs[specs.length - 1];
      if (!next) return ok({ openCycleId: null, created: false });
      specs = [{ ...next, periodStartAt: lastCutoff ?? next.periodStartAt }];
      const versionId = await scheduleVersionId(ctx.tx, ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const s = specs[0] ?? next;
        const rows = await q(w)<{ id: string }[]>`
          insert into pay.pay_cycles (cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id)
          values (${p.value.cadence}, ${s.periodStartAt}, ${s.cutoffAt}, ${s.scheduledPayOn}, ${s.sendNotBeforeAt}, ${versionId}) returning id`;
        return ok({ openCycleId: rows[0]?.id ?? null, created: true });
      });
    }),
});
