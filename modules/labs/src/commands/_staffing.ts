/**
 * 14's counts per engagement (`staffing.GetEngagementStaffingCounts`, one engagement per call), used for notice
 * recipient counts and the phase and pause guards. Not suppressed for these internal uses: the counts never leave
 * the command except as a band (`practitionerCountBand`) or a suppressed aggregate.
 */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { GetEngagementStaffingCounts } from '@pantheons/contracts/staffing';
import { upstreamTyped } from '../queries/upstream';

export interface EngagementCounts {
  /** Placements doing the work now (`active` + `noticeGiven`: still working through their notice). */
  readonly activePlacements: number;
  readonly openOffers: number;
  /** Every placement not yet ended (`onboarding` + `active` + `noticeGiven`). */
  readonly placementsNotEnded: number;
}

export async function staffingCounts(
  ctx: Pick<CommandContext, 'query' | 'tx'>,
  engagements: readonly { readonly id: string; readonly labOrgId: string }[],
): Promise<Result<Map<string, EngagementCounts>>> {
  const map = new Map<string, EngagementCounts>();
  for (const e of engagements) {
    const r = await upstreamTyped(ctx.query, ctx.tx, GetEngagementStaffingCounts, { engagementId: e.id, labOrgId: e.labOrgId });
    if (!r.ok) return r;
    map.set(e.id, { activePlacements: r.value.active + r.value.noticeGiven, openOffers: r.value.openOffers, placementsNotEnded: r.value.onboarding + r.value.active + r.value.noticeGiven });
  }
  return ok(map);
}
