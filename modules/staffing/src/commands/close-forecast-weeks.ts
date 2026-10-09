/**
 * staffing.CloseForecastWeeks, job `staffing.close_forecast_weeks` (Mondays; 14 §4.2 "Accuracy"): writes the realised
 * worked seconds of the week that just closed, once per forecast row (`staffing.record_forecast_actual`), from 15's
 * `GetWeeklyHoursByField`. A 15 failure retries next run; nothing is estimated.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { fieldHours, isoWeekOf, weekStart } from '../domain/intake';
import { addDays } from '../domain/matching';
import { sql } from '../infra/db';
import { callExternal, WorkGetWeeklyHoursByField } from '../infra/external';
import { engagementsOfField, listPanels } from '../infra/panels-repo';
import { todayIn } from './_shared';

export const CloseForecastWeeks = defineCommand({
  name: 'staffing.CloseForecastWeeks',
  input: z.object({}),
  output: z.object({ closed: z.number().int(), unavailable: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const week = addDays(weekStart(todayIn(ctx)), -7);
    let closed = 0;
    let unavailable = 0;
    for (const panel of await listPanels(ctx.tx)) {
      const rows = await sql(ctx.tx)<{ id: string }[]>`select id from staffing.demand_forecasts where panel_id = ${panel.id} and week_on = ${week} and actual_worked_seconds is null`;
      if (rows.length === 0) continue;
      const hours = await callExternal(ctx, WorkGetWeeklyHoursByField, { weeks: 2 });
      const worked = hours.ok ? fieldHours(hours.value, await engagementsOfField(ctx.tx, panel.fieldId)).byWeek.get(isoWeekOf(week)) ?? 0 : null;
      const actual = worked === null ? undefined : { workedSeconds: worked };
      if (!actual) {
        unavailable += 1;
        continue;
      }
      await ctx.asWriter('staffing', async (w) => {
        for (const r of rows) await sql(w)`select staffing.record_forecast_actual(${r.id}, ${actual.workedSeconds})`;
      });
      closed += rows.length;
    }
    return ok({ closed, unavailable });
  },
});
