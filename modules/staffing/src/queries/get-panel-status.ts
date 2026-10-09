/** staffing.GetPanelStatus (14 §5.2; M-03, M-04, M-19, M-18): public facts of a listed panel through `public_panels_v`. */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetPanelStatus } from '@pantheons/contracts/staffing';
import { sql } from '../infra/db';

export const getPanelStatus = defineQuery(GetPanelStatus, {
  handler: async (ctx, input) => {
    const rows = await sql(ctx.tx)<{ panel_id: string; slug: string; display_name_key: string; intake_status: 'open' | 'waitlist_only' | 'closed'; forecast_status: 'current' | 'stale' | 'none'; published_expected_on: string | null }[]>`
      select panel_id, slug, display_name_key, intake_status, forecast_status, published_expected_on::text from staffing.public_panels_v where slug = ${input.slug}`;
    const r = rows[0];
    return ok({ panel: r ? { panelId: r.panel_id, slug: r.slug, displayNameKey: r.display_name_key, intakeStatus: r.intake_status, forecastStatus: r.forecast_status, publishedExpectedOn: r.published_expected_on } : null, asOf: ctx.now });
  },
});
