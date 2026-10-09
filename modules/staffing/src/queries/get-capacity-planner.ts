/**
 * staffing.GetCapacityPlanner (14 §4.2, §5.2; A-05): per panel the intake, places, admitted / waitlisted / never
 * offered, idle practitioners (count only), the latest forecast series with realised hours, the recommendation and
 * the published wait. Staff with `panels:read` (RLS).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetCapacityPlanner } from '@pantheons/contracts/staffing';
import { staff } from '../domain/authz';
import { readNumber } from '../infra/db';
import { currentIntakeSetting, findPanel, idleCount, latestForecast, listPanels, memberCounts } from '../infra/panels-repo';
import { sql } from '../infra/db';

export const getCapacityPlanner = defineQuery(GetCapacityPlanner, {
  authorize: staff('supply_ops', 'delivery_lead', 'data_owner', 'comms_editor'),
  handler: async (ctx, input) => {
    const panels = input.panelId ? [await findPanel(ctx.tx, input.panelId)].filter((p) => p !== null) : await listPanels(ctx.tx);
    const idleDays = await readNumber(ctx, 'staffing.idle_priority_days');
    const lookahead = await readNumber(ctx, 'C7.intake_lookahead_weeks');
    const out = [];
    for (const p of panels) {
      const counts = await memberCounts(ctx.tx, p.id);
      const f = await latestForecast(ctx.tx, p.id);
      const setting = await currentIntakeSetting(ctx.tx, p.id);
      const version = setting ? (await sql(ctx.tx)<{ v: number }[]>`select version_no as v from staffing.intake_settings where id = ${setting.id}`)[0]?.v ?? null : null;
      let recommended: number | null = null;
      if (f && lookahead.ok && p.forecastStatus === 'current') {
        recommended = 0;
        for (const w of f.weeks.slice(0, lookahead.value)) recommended = Math.max(recommended, w.newPlacesForecast);
      } else if (p.forecastStatus !== 'current') recommended = 0;
      out.push({
        panelId: p.id, slug: p.slug, displayNameKey: p.displayNameKey, intakeStatus: p.intakeStatus, forecastStatus: p.forecastStatus, publishedExpectedOn: p.publishedExpectedOn,
        fieldId: p.fieldId, placesRemaining: p.placesRemaining, computedExpectedOn: p.computedExpectedOn, forecastAsOf: p.forecastAsOf, admitted: counts.admitted, waitlisted: counts.waitlisted,
        neverOffered: counts.neverOffered, idle: idleDays.ok ? await idleCount(ctx.tx, p.id, idleDays.value, ctx.now) : null, placesRecommended: recommended,
        intakeVersion: setting && version !== null ? { versionNo: version, placesSet: setting.placesSet, waitlistOrderRule: setting.waitlistOrderRule, effectiveAt: setting.effectiveAt } : null,
        forecast: (f?.weeks ?? []).map((w) => ({ weekOn: w.weekOn, signedSowSeconds: w.signedSowSeconds, pipelineWeightedSeconds: w.pipelineWeightedSeconds, capacitySeconds: w.capacitySeconds, newPlacesForecast: w.newPlacesForecast, actualWorkedSeconds: w.actualWorkedSeconds })),
      });
    }
    return ok({ panels: out, asOf: ctx.now });
  },
});
