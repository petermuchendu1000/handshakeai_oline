/**
 * comms.MonitorSendBudget (job `comms.budget_monitor`, 22 §4.4, §7): creates today's and this month's counter rows from
 * the parameters, and emits comms.send_budget.threshold_reached once per period at 70% and at the Resend Pro upgrade
 * trigger (02 row 9, 35 R-150); the catalogue turns it into `staff.send_budget_threshold` for the data owner.
 */
import { CommsSendBudgetThresholdReached } from '@pantheons/contracts/comms';
import { defineCommand, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { budgetRows, ensureBudgetRows } from '../infra/budget-repo';
import { readNumbers } from '../infra/parameters';
import { isCommsSystem } from './authorize';

export const BUDGET_MONITOR_JOB = 'comms.budget_monitor';

export const MonitorSendBudget = defineCommand({
  name: 'comms.MonitorSendBudget',
  input: z.object({}),
  output: z.object({ alerts: z.number().int(), dayUsed: z.number().int(), monthUsed: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, BUDGET_MONITOR_JOB),
  handler: async (ctx) => {
    const p = await readNumbers(ctx, ['comms.resend_daily_limit', 'comms.resend_monthly_limit', 'comms.resend_daily_reserve']);
    if (!p.ok) return p;
    await ctx.asWriter('comms', (w) => ensureBudgetRows(w, ctx.now, p.value['comms.resend_daily_limit'], p.value['comms.resend_monthly_limit'], p.value['comms.resend_daily_reserve']));
    const rows = await budgetRows(ctx.tx, ctx.now);
    let alerts = 0;
    for (const r of rows) {
      const kinds: ('alert_70' | 'upgrade_trigger' | 'exhausted')[] = [];
      if (r.alert70At) kinds.push('alert_70');
      if (r.upgradeTriggerAt) kinds.push('upgrade_trigger');
      if (r.usedCount >= r.limitCount) kinds.push('exhausted');
      for (const kind of kinds) {
        const seen = await sqlOf(ctx.tx)`select 1 from platform.outbox_events where type = 'comms.send_budget.threshold_reached'
                                          and payload ->> 'period' = ${r.period} and payload ->> 'period_start' = ${r.periodStart} and payload ->> 'kind' = ${kind} limit 1`;
        if (seen.length > 0) continue;
        const e = await ctx.emit(CommsSendBudgetThresholdReached, { provider: 'resend', period: r.period, period_start: r.periodStart, used: r.usedCount, limit: r.limitCount, kind }, { aggregateId: r.id });
        if (!e.ok) return e;
        alerts += 1;
      }
    }
    const day = rows.find((r) => r.period === 'day');
    const month = rows.find((r) => r.period === 'month');
    return ok({ alerts, dayUsed: day?.usedCount ?? 0, monthUsed: month?.usedCount ?? 0 });
  },
});
