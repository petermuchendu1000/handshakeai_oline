/** The published pay schedule from parameters (17 §3.2, §7 pay.open_cycles; D-25). */
import { ok, type CommandContext, type QueryContext, type Result } from '@pantheons/kernel';
import { cyclesToOpen, WEEKDAYS_ONLY, type CycleSpec, type ScheduleParameters } from '../domain/schedule';
import { numberParam, textParam } from './_shared';

type Ctx = Pick<CommandContext | QueryContext, 'query' | 'tx' | 'getParameter' | 'now'>;

export async function scheduleParameters(ctx: Ctx): Promise<Result<ScheduleParameters>> {
  const cadence = await textParam(ctx, 'pay.cycle_cadence');
  if (!cadence.ok) return cadence;
  const anchor = await textParam(ctx, 'pay.cycle_anchor_cutoff_at');
  if (!anchor.ok) return anchor;
  const offset = await numberParam(ctx, 'pay.pay_day_offset_business_days');
  if (!offset.ok) return offset;
  const send = await textParam(ctx, 'pay.send_time_local');
  if (!send.ok) return send;
  const horizon = await numberParam(ctx, 'pay.cycle_horizon_count');
  if (!horizon.ok) return horizon;
  return ok({ cadence: cadence.value === 'weekly' ? 'weekly' : 'biweekly', anchorCutoffAt: anchor.value, payDayOffsetBusinessDays: offset.value, sendTimeLocal: send.value, horizon: horizon.value });
}

/** The next `count` cycles after `lastCutoffAt` (or the one covering now), for the schedule strip (A-16, E-29, M-10). */
export async function upcomingCycles(ctx: Ctx, lastCutoffAt: string | null, count: number): Promise<CycleSpec[]> {
  const p = await scheduleParameters(ctx);
  if (!p.ok) return [];
  return cyclesToOpen(ctx.now, lastCutoffAt, 0, { ...p.value, horizon: count }, WEEKDAYS_ONLY);
}
