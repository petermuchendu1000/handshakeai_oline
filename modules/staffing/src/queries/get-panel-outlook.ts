/**
 * staffing.GetPanelOutlook (14 §5.2; E-19, W-07, E-05, E-15): the practitioner's own memberships with the expected
 * admission date (never a position, D-69) and the listed panels with their published waits. Ledger figures come from 20.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetPanelOutlook } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { sql } from '../infra/db';

type Row = { panel_id: string; slug: string; display_name_key: string; intake_status: 'open' | 'waitlist_only' | 'closed'; forecast_status: 'current' | 'stale' | 'none'; published_expected_on: string | null };

export const getPanelOutlook = defineQuery(GetPanelOutlook, {
  authorize: isPractitioner,
  handler: async (ctx) => {
    const s = sql(ctx.tx);
    const panels = await s<Row[]>`select panel_id, slug, display_name_key, intake_status, forecast_status, published_expected_on::text from staffing.public_panels_v order by slug`;
    const mine = await s<(Row & { membership_id: string; status: 'admitted' | 'waitlisted' | 'inactive'; expected_admission_on: string | null; admitted_at: Date | null; rule: 'first_come' | 'sub_field_need' | null })[]>`
      select m.id as membership_id, m.status, m.expected_admission_on::text, m.admitted_at, v.panel_id, v.slug, v.display_name_key, v.intake_status, v.forecast_status, v.published_expected_on::text,
             null::text as rule
        from staffing.panel_memberships m join staffing.public_panels_v v on v.panel_id = m.panel_id
       where m.practitioner_id = ${ctx.actor.practitionerId as string} order by m.created_at`;
    const fact = (r: Row) => ({ panelId: r.panel_id, slug: r.slug, displayNameKey: r.display_name_key, intakeStatus: r.intake_status, forecastStatus: r.forecast_status, publishedExpectedOn: r.published_expected_on });
    return ok({
      memberships: mine.map((m) => ({ ...fact(m), membershipId: m.membership_id, status: m.status, expectedAdmissionOn: m.expected_admission_on, admittedAt: m.admitted_at?.toISOString() ?? null, waitlistOrderRule: m.rule })),
      panels: panels.map(fact),
      asOf: ctx.now,
    });
  },
});
