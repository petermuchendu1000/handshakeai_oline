/** staffing.GetEngagementStaffingCounts (14 §5.2; L-04, M-04, M-05; 13): stage counts through the definer helper; churn suppressed below 5. */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetEngagementStaffingCounts } from '@pantheons/contracts/staffing';
import { sql } from '../infra/db';
import { suppressSmallN } from './_shared';

export const getEngagementStaffingCounts = defineQuery(GetEngagementStaffingCounts, {
  handler: async (ctx, input) => {
    const r = (await sql(ctx.tx)<{ open_offers: number; onboarding: number; active: number; ending: number; ended: number; early_endings: number }[]>`
      select * from staffing.engagement_staffing_counts(${input.labOrgId}, ${input.engagementId})`)[0];
    return ok({ openOffers: r?.open_offers ?? 0, onboarding: r?.onboarding ?? 0, active: r?.active ?? 0, noticeGiven: r?.ending ?? 0, ended: r?.ended ?? 0, earlyEndings: suppressSmallN(r?.early_endings ?? 0) });
  },
});
