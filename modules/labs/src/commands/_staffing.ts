/** 14's counts per engagement (GetEngagementStaffingCounts), the recipient counts of notices and the phase guards. */
import { ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { StaffingGetEngagementStaffingCounts, staffingCountsShape, upstream } from '../queries/upstream';

export interface EngagementCounts {
  readonly activePlacements: number;
  readonly openOffers: number;
  readonly placementsNotEnded: number;
}

export async function staffingCounts(ctx: Pick<CommandContext, 'query' | 'tx'>, engagementIds: readonly string[]): Promise<Result<Map<string, EngagementCounts>>> {
  if (engagementIds.length === 0) return ok(new Map());
  const r = await upstream(ctx.query, ctx.tx, StaffingGetEngagementStaffingCounts, { engagementIds: [...engagementIds] }, staffingCountsShape);
  if (!r.ok) return r;
  const map = new Map<string, EngagementCounts>();
  for (const e of r.value.engagements) {
    map.set(toUuid(e.engagementId), { activePlacements: e.activePlacements, openOffers: e.openOffers, placementsNotEnded: e.placementsNotEnded ?? e.activePlacements });
  }
  for (const id of engagementIds) if (!map.has(id)) map.set(id, { activePlacements: 0, openOffers: 0, placementsNotEnded: 0 });
  return ok(map);
}
