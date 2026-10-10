/**
 * staffing.ComputeDemandForecasts, job `staffing.compute_demand_forecasts` (daily and on `labs.sow.signed`; 14 §3.3,
 * §4.2). Method wfi-1.0 per panel: signed-SOW and weighted pipeline hours (13) against admitted capacity (11, 15).
 * Fail closed (X9, AP11): no demand in the horizon ⇒ `forecast_status = none`; a forecast older than
 * `C7.forecast_max_age_days` ⇒ `stale`; either forces an open intake to `waitlist_only` with a system DR
 * `INTAKE/forecast_lapsed`. A query failure leaves the previous forecast (it goes stale by age).
 */
import type { fail} from '@pantheons/kernel';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPanelForecastComputed, StaffingPanelIntakeChanged } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { computeForecast, fieldHours, FORECAST_METHOD_VERSION, weekStart, type ForecastParameters } from '../domain/intake';
import { addDays } from '../domain/matching';
import { readNumbers } from '../infra/db';
import { callExternal, demandWeeksForField, LabsListDemandSchedule, WorkGetWeeklyHoursByField } from '../infra/external';
import { engagementsOfField, insertForecastRows, listPanels, memberCapacities, memberCounts, setForecastStatus, setPanelIntake, weeklyDepartureRateBps, type PanelRow } from '../infra/panels-repo';
import { decide, todayIn } from './_shared';

export const ComputeDemandForecasts = defineCommand({
  name: 'staffing.ComputeDemandForecasts',
  input: z.object({ runId: z.uuid(), panelIds: z.array(z.uuid()).optional() }),
  output: z.object({ computed: z.number().int(), none: z.number().int(), stale: z.number().int(), lapsed: z.number().int(), unavailable: z.number().int() }),
  // Conditional DR: only a lapse is a decision (system DR `INTAKE/forecast_lapsed`); a plain forecast run is not.
  consequential: false,
  commitments: ['C7'],
  errors: [],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const params = await readNumbers(ctx, [
      'C7.forecast_horizon_weeks', 'C7.intake_lookahead_weeks', 'C7.pipeline_only_places_fraction', 'C7.forecast_max_age_days',
      'staffing.availability_factor_floor_bps', 'staffing.availability_factor_default_bps', 'staffing.availability_factor_min_n',
    ]);
    if (!params.ok) return params;
    const p: ForecastParameters = {
      horizonWeeks: params.value['C7.forecast_horizon_weeks'],
      lookaheadWeeks: params.value['C7.intake_lookahead_weeks'],
      pipelineOnlyPlacesFractionBps: params.value['C7.pipeline_only_places_fraction'],
      availabilityFactorFloorBps: params.value['staffing.availability_factor_floor_bps'],
      availabilityFactorDefaultBps: params.value['staffing.availability_factor_default_bps'],
      availabilityFactorMinN: params.value['staffing.availability_factor_min_n'],
    };
    const maxAgeDays = params.value['C7.forecast_max_age_days'];
    const firstWeek = addDays(weekStart(todayIn(ctx)), 7);
    const panels = (await listPanels(ctx.tx)).filter((x) => !input.panelIds || input.panelIds.includes(x.id));
    const counts = { computed: 0, none: 0, stale: 0, lapsed: 0, unavailable: 0 };

    const lapse = async (panel: PanelRow, status: 'none' | 'stale'): Promise<ReturnType<typeof fail> | null> => {
      if (panel.intakeStatus !== 'open') return null;
      const dr = await decide(ctx, {
        action: 'INTAKE/forecast_lapsed', reasoning: `No current forecast (${status}); intake moves to waitlist only (Work-First Intake).`,
        subject: { type: 'panel', id: panel.id }, commitments: ['C7'], proposedByRule: `${FORECAST_METHOD_VERSION}:${status}`,
      });
      if (!dr.ok) return dr;
      const r = await ctx.asWriter('staffing', async (w) => {
        await setPanelIntake(w, panel.id, 'waitlist_only', 0, null);
        return ctx.emit(
          StaffingPanelIntakeChanged,
          { panel_id: formatTypedId('pnl', panel.id), field_id: formatTypedId('fld', panel.fieldId), intake_status: 'waitlist_only', places_remaining: 0, reason: 'forecast_lapsed', intake_setting_id: formatTypedId('ins', panel.currentIntakeSettingId ?? panel.id) },
          { aggregateId: panel.id },
        );
      });
      if (!r.ok) return r;
      counts.lapsed += 1;
      return null;
    };

    for (const panel of panels) {
      // `null` means the figures cannot be trusted (D-38's pipeline weights are undecided), which is handled like
      // 13 being down: the previous forecast stands and ages out, rather than an understated one closing intake.
      const demand = await callExternal(ctx, LabsListDemandSchedule, { weeks: p.horizonWeeks });
      const demandWeeks = demand.ok ? demandWeeksForField(demand.value, panel.fieldId) : null;
      if (demandWeeks === null) {
        counts.unavailable += 1;
        const ageDays = panel.forecastAsOf === null ? Infinity : (Date.parse(ctx.now) - Date.parse(panel.forecastAsOf)) / 86_400_000;
        if (panel.forecastStatus === 'current' && ageDays > maxAgeDays) {
          const lapsed = await lapse(panel, 'stale');
          if (lapsed) return lapsed;
          await ctx.asWriter('staffing', (w) => setForecastStatus(w, panel.id, 'stale', null, panel.computedExpectedOn));
          counts.stale += 1;
        }
        continue;
      }
      const hours = await callExternal(ctx, WorkGetWeeklyHoursByField, { weeks: 8 });
      const fieldRows = hours.ok ? fieldHours(hours.value, await engagementsOfField(ctx.tx, panel.fieldId)) : null;
      const members = await memberCapacities(ctx.tx, panel.id);
            const admitted = (await memberCounts(ctx.tx, panel.id)).admitted;
      const weeks = Array.from({ length: p.horizonWeeks }, (_, i) => {
        const weekOn = addDays(firstWeek, 7 * i);
        const rows = demandWeeks.filter((r) => r.weekOn === weekOn);
        return { weekOn, signedSowSeconds: rows.reduce((n, r) => n + r.signedSowSeconds, 0), pipelineWeightedSeconds: rows.reduce((n, r) => n + r.pipelineWeightedSeconds, 0) };
      });
      const forecast = computeForecast(
        {
          weeks,
          members: members.map((m) => ({ declaredWeeklySeconds: m.declaredWeeklySeconds, availableFromOn: m.availableFromOn, pausedUntil: m.pausedUntil, actualOverDeclaredBps: null })),
          medianWorkedWeeklySeconds: fieldRows?.medianPerActive ?? null,
          weeklyDepartureRateBps: await weeklyDepartureRateBps(ctx.tx, panel.id, ctx.now),
          admittedCount: admitted,
        },
        p,
      );
      if (forecast.status === 'none') {
        const lapsed = await lapse(panel, 'none');
        if (lapsed) return lapsed;
        await ctx.asWriter('staffing', (w) => setForecastStatus(w, panel.id, 'none', null, null));
        counts.none += 1;
      } else {
        const written = await ctx.asWriter('staffing', async (w) => {
          await insertForecastRows(w, input.runId, panel.id, FORECAST_METHOD_VERSION, forecast.weeks);
          await setForecastStatus(w, panel.id, 'current', ctx.now, panel.computedExpectedOn);
          return ctx.emit(
            StaffingPanelForecastComputed,
            { panel_id: formatTypedId('pnl', panel.id), run_id: input.runId, forecast_status: 'current', places_recommended: forecast.placesRecommended, computed_expected_on: panel.computedExpectedOn ?? firstWeek },
            { aggregateId: panel.id },
          );
        });
        if (!written.ok) return written;
        counts.computed += 1;
      }
    }
    return ok(counts);
  },
});
