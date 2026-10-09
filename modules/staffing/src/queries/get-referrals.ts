/** staffing.GetReferrals (v1, 14 §5.2; E-44): own links with caps used this month, status tiles and each referral's outcome. */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetReferrals } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { codesOf, referralsWhere, usesThisMonth } from '../infra/referrals-repo';

export const getReferrals = defineQuery(GetReferrals, {
  authorize: isPractitioner,
  handler: async (ctx) => {
    const codes = await codesOf(ctx.tx, ctx.actor.practitionerId as string);
    const referrals = codes.length > 0 ? await referralsWhere(ctx.tx, { codeIds: codes.map((c) => c.id) }) : [];
    const tiles: Record<string, number> = {};
    for (const r of referrals) tiles[r.status] = (tiles[r.status] ?? 0) + 1;
    const links = [];
    for (const c of codes) links.push({ referralCodeId: c.id, code: c.code, status: c.status, panelId: c.panelId, engagementId: c.engagementId, monthlyUseCap: c.monthlyUseCap, usedThisMonth: await usesThisMonth(ctx.tx, c.id, ctx.now), bonusTermsVersionRef: c.bonusTermsVersionRef });
    return ok({ links, tiles, referrals: referrals.map((r) => ({ referralId: r.id, status: r.status, notEligibleReasonCode: r.notEligibleReasonCode, attributedAt: r.attributedAt, qualifiedAt: r.qualifiedAt })) });
  },
});
