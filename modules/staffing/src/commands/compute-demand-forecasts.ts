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
import { computeForecast, fieldHours, FORECAST_METHOD_VERSION, hasMeasuredAvailability, needsPipelineOnlyFraction, weekStart, type ForecastParameters, type MemberCapacity } from '../domain/intake';
import { addDays } from '../domain/matching';
import { readNumber, readNumbers } from '../infra/db';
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
    // Only the two parameters EVERY run needs are read up front. Four of the seven this used to demand have no
    // value in any document and are deliberately unseeded (`C7.pipeline_only_places_fraction` and
    // `C7.forecast_max_age_days` per migration `20261009000600`; `staffing.availability_factor_floor_bps` and
    // `_min_n` per `20261010400300`, which reports them as owed to module 14), so the eager read failed
    // `PLATFORM.PARAMETER_MISSING` before the first panel was looked at: no forecast was ever computed, every
    // panel stayed `forecast_status = none`, and `SetPanelIntake` refused `STAFFING.FORECAST_NOT_CURRENT` for
    // ever. Each of the four is now read on the branch that uses it, and the branch fails closed and loud if
    // the value it genuinely needs is still unset — the same correction `labs.SendSow` had (5d8272f).
    const params = await readNumbers(ctx, ['C7.forecast_horizon_weeks', 'C7.intake_lookahead_weeks']);
    if (!params.ok) return params;
    const horizonWeeks = params.value['C7.forecast_horizon_weeks'];
    const lookaheadWeeks = params.value['C7.intake_lookahead_weeks'];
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
      // `null` means the figures cannot be trusted (this field's only demand is pipeline hours whose D-38 weights
      // are undecided), which is handled like 13 being down: the previous forecast stands and ages out, rather
      // than an understated one closing intake. Signed-SOW hours are never discarded (see `demandWeeksForField`).
      const demand = await callExternal(ctx, LabsListDemandSchedule, { weeks: horizonWeeks });
      const demandWeeks = demand.ok ? demandWeeksForField(demand.value, panel.fieldId) : null;
      if (demandWeeks === null) {
        counts.unavailable += 1;
        // §3.3: only an existing `current` forecast can age into `stale`, so `C7.forecast_max_age_days` is read
        // here and nowhere else. If it is still unset the run fails loudly rather than leaving an open panel on
        // a forecast whose age nobody can judge.
        if (panel.forecastStatus !== 'current') continue;
        const maxAgeDays = await readNumber(ctx, 'C7.forecast_max_age_days');
        if (!maxAgeDays.ok) return maxAgeDays;
        const ageDays = panel.forecastAsOf === null ? Infinity : (Date.parse(ctx.now) - Date.parse(panel.forecastAsOf)) / 86_400_000;
        if (ageDays > maxAgeDays.value) {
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
      const weeks = Array.from({ length: horizonWeeks }, (_, i) => {
        const weekOn = addDays(firstWeek, 7 * i);
        const rows = demandWeeks.filter((r) => r.weekOn === weekOn);
        return { weekOn, signedSowSeconds: rows.reduce((n, r) => n + r.signedSowSeconds, 0), pipelineWeightedSeconds: rows.reduce((n, r) => n + r.pipelineWeightedSeconds, 0) };
      });
      // `actualOverDeclaredBps` is `null` for every member because nothing computes the per-member actual ÷
      // declared ratio yet (15 actuals ÷ 11 declared, §4.2 α; reported as owed), so α is the default and the
      // floor and cohort size have nothing to act on. `hasMeasuredAvailability` keeps that honest instead of
      // assumed: the moment the ratio is wired, both parameters are read and required.
      const memberCapacityInputs: MemberCapacity[] = members.map((m) => ({
        declaredWeeklySeconds: m.declaredWeeklySeconds, availableFromOn: m.availableFromOn, pausedUntil: m.pausedUntil, actualOverDeclaredBps: null,
      }));
      const defaultBps = await readNumber(ctx, 'staffing.availability_factor_default_bps');
      if (!defaultBps.ok) return defaultBps;
      const measured = hasMeasuredAvailability(memberCapacityInputs);
      const floorBps = measured ? await readNumber(ctx, 'staffing.availability_factor_floor_bps') : null;
      if (floorBps !== null && !floorBps.ok) return floorBps;
      const minN = measured ? await readNumber(ctx, 'staffing.availability_factor_min_n') : null;
      if (minN !== null && !minN.ok) return minN;
      const fraction = needsPipelineOnlyFraction(weeks) ? await readNumber(ctx, 'C7.pipeline_only_places_fraction') : null;
      if (fraction !== null && !fraction.ok) return fraction;
      const p: ForecastParameters = {
        horizonWeeks,
        lookaheadWeeks,
        pipelineOnlyPlacesFractionBps: fraction === null ? null : fraction.value,
        availabilityFactorFloorBps: floorBps === null ? null : floorBps.value,
        availabilityFactorDefaultBps: defaultBps.value,
        availabilityFactorMinN: minN === null ? null : minN.value,
      };
      const forecast = computeForecast(
        {
          weeks,
          members: memberCapacityInputs,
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
