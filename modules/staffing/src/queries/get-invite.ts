/** staffing.GetInvite (v1, 14 §5.2, §6.2; M-18): public facts of a code through the definer lookup; never the referrer's id. */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetInvite } from '@pantheons/contracts/staffing';
import { sql } from '../infra/db';

export const getInvite = defineQuery(GetInvite, {
  handler: async (ctx, input) => {
    const s = sql(ctx.tx);
    const code = input.code.trim().toUpperCase();
    const r = (await s<{ referral_code_id: string; status: 'active' | 'paused' | 'revoked'; referrer_display: 'name' | 'colleague_in_field'; panel_id: string | null; engagement_id: string | null; bonus_terms_version_ref: string }[]>`
      select * from staffing.invite_by_code(${code})`)[0];
    if (!r) return ok({ state: 'invalid' as const, referrerDisplay: null, panel: null, engagementId: null, bonusTermsVersionRef: null });
    const p = r.panel_id ? (await s<{ panel_id: string; slug: string; display_name_key: string; intake_status: 'open' | 'waitlist_only' | 'closed'; forecast_status: 'current' | 'stale' | 'none'; published_expected_on: string | null }[]>`
      select panel_id, slug, display_name_key, intake_status, forecast_status, published_expected_on::text from staffing.public_panels_v where panel_id = ${r.panel_id}`)[0] : undefined;
    return ok({
      state: r.status === 'active' ? ('valid' as const) : r.status === 'paused' ? ('paused' as const) : ('revoked' as const),
      referrerDisplay: r.referrer_display,
      panel: p ? { panelId: p.panel_id, slug: p.slug, displayNameKey: p.display_name_key, intakeStatus: p.intake_status, forecastStatus: p.forecast_status, publishedExpectedOn: p.published_expected_on } : null,
      engagementId: r.engagement_id,
      bonusTermsVersionRef: r.bonus_terms_version_ref,
    });
  },
});
