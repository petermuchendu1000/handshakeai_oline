/**
 * The `work.work_eligibility` projection (15 §2.2, §5.4): built from 14, 18, 25 and 13 events. Restriction columns
 * serve the UI banner only; `ReserveNextBrief` reads restrictions synchronously (35 R-096). Each handler records the
 * event it applied (`source_event_id`).
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction, Instant } from '@pantheons/kernel';
import { at, atReq, type RawRow } from './rows';

export interface EligibilityRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly engagementId: string;
  readonly labOrgId: string;
  readonly placementId: string | null;
  readonly placementStatus: 'active' | 'ended' | 'none';
  readonly readyAt: Instant | null;
  readonly endsOn: string | null;
  readonly lockedRateMinor: string | null;
  readonly rateUnit: string | null;
  readonly currency: string | null;
  readonly newBriefsBlocked: boolean;
  readonly inFlightBlocked: boolean;
  readonly restrictionIds: readonly string[];
  readonly protectedOptedIn: boolean;
  readonly protectedCapReachedUntil: Instant | null;
  readonly projectPaused: boolean;
  readonly protectiveLockActive: boolean;
  readonly updatedAt: Instant;
}

const toRow = (r: RawRow): EligibilityRow => ({
  id: r['id'] as string,
  practitionerId: r['practitioner_id'] as string,
  engagementId: r['engagement_id'] as string,
  labOrgId: r['lab_org_id'] as string,
  placementId: (r['placement_id'] as string | null) ?? null,
  placementStatus: r['placement_status'] as EligibilityRow['placementStatus'],
  readyAt: at(r['ready_at'] as Date | null),
  endsOn: r['ends_on'] === null ? null : String(r['ends_on'] instanceof Date ? (r['ends_on'] as Date).toISOString().slice(0, 10) : r['ends_on']),
  lockedRateMinor: r['locked_rate_minor'] === null ? null : String(r['locked_rate_minor']),
  rateUnit: (r['rate_unit'] as string | null) ?? null,
  currency: r['currency'] === null ? null : String(r['currency']).trim(),
  newBriefsBlocked: Boolean(r['new_briefs_blocked']),
  inFlightBlocked: Boolean(r['in_flight_blocked']),
  restrictionIds: (r['restriction_ids'] as string[]) ?? [],
  protectedOptedIn: Boolean(r['protected_opted_in']),
  protectedCapReachedUntil: at(r['protected_cap_reached_until'] as Date | null),
  projectPaused: Boolean(r['project_paused']),
  protectiveLockActive: Boolean(r['protective_lock_active']),
  updatedAt: atReq(r['updated_at'] as Date),
});

export async function findEligibility(tx: DbTransaction, practitionerId: string, engagementId: string): Promise<EligibilityRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select *, locked_rate_minor::text as locked_rate_minor from work.work_eligibility where practitioner_id = ${practitionerId} and engagement_id = ${engagementId}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function eligibilityOfPractitioner(tx: DbTransaction, practitionerId: string): Promise<EligibilityRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`select *, locked_rate_minor::text as locked_rate_minor from work.work_eligibility where practitioner_id = ${practitionerId}`;
  return rows.map(toRow);
}

export async function eligibilityByPlacement(tx: DbTransaction, placementId: string): Promise<EligibilityRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select *, locked_rate_minor::text as locked_rate_minor from work.work_eligibility where placement_id = ${placementId}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function eligibilityByEngagements(tx: DbTransaction, engagementIds: readonly string[]): Promise<EligibilityRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`select *, locked_rate_minor::text as locked_rate_minor from work.work_eligibility where engagement_id = any(${engagementIds as string[]})`;
  return rows.map(toRow);
}

export async function upsertEligibility(
  w: DbTransaction,
  e: { practitionerId: string; engagementId: string; labOrgId: string; placementId: string | null; placementStatus: EligibilityRow['placementStatus']; lockedRateMinor: string | null; rateUnit: string | null; currency: string | null; readyAt?: Instant | null; sourceEventId: string },
): Promise<void> {
  await sqlOf(w)`
    insert into work.work_eligibility (practitioner_id, engagement_id, lab_org_id, placement_id, placement_status, ready_at, locked_rate_minor, rate_unit, currency, source_event_id, updated_at)
    values (${e.practitionerId}, ${e.engagementId}, ${e.labOrgId}, ${e.placementId}, ${e.placementStatus}, ${e.readyAt ?? null}, ${e.lockedRateMinor}::bigint,
            ${e.rateUnit}, ${e.currency}, ${e.sourceEventId}, now())
    on conflict (practitioner_id, engagement_id) do update
      set lab_org_id = excluded.lab_org_id, placement_id = excluded.placement_id, placement_status = excluded.placement_status,
          ready_at = coalesce(excluded.ready_at, work_eligibility.ready_at),
          locked_rate_minor = coalesce(excluded.locked_rate_minor, work_eligibility.locked_rate_minor),
          rate_unit = coalesce(excluded.rate_unit, work_eligibility.rate_unit), currency = coalesce(excluded.currency, work_eligibility.currency),
          source_event_id = excluded.source_event_id, updated_at = now()`;
}

/** Patches eligibility rows matched by placement, practitioner, engagement or lab (projection handlers). */
export async function patchEligibility(
  w: DbTransaction,
  match: { placementId?: string; practitionerId?: string; engagementIds?: readonly string[]; labOrgId?: string },
  patch: Partial<Record<'placement_status' | 'ready_at' | 'ends_on' | 'locked_rate_minor' | 'new_briefs_blocked' | 'in_flight_blocked' | 'protected_opted_in' | 'protected_cap_reached_until' | 'project_paused' | 'protective_lock_active', string | number | boolean | null>>,
  sourceEventId: string,
): Promise<number> {
  const sql = sqlOf(w);
  const full = { ...patch, source_event_id: sourceEventId };
  const rows = await sql`
    update work.work_eligibility set ${sql(full as Record<string, unknown>, Object.keys(full))}, updated_at = now()
     where (${match.placementId ?? null}::uuid is null or placement_id = ${match.placementId ?? null})
       and (${match.practitionerId ?? null}::uuid is null or practitioner_id = ${match.practitionerId ?? null})
       and (${match.engagementIds ? (match.engagementIds as string[]) : null}::uuid[] is null or engagement_id = any(${match.engagementIds ? (match.engagementIds as string[]) : null}))
       and (${match.labOrgId ?? null}::uuid is null or lab_org_id = ${match.labOrgId ?? null})
    returning id`;
  return rows.length;
}

/** Adds or removes a restriction id on a practitioner's rows (UI banner only). */
export async function setRestrictionOnEligibility(w: DbTransaction, practitionerId: string, engagementId: string | null, restrictionId: string, add: boolean, flags: { newBriefs: boolean; inFlight: boolean }, sourceEventId: string): Promise<void> {
  await sqlOf(w)`
    update work.work_eligibility set
           restriction_ids = case when ${add} then array(select distinct unnest(restriction_ids || ${restrictionId}::uuid)) else array_remove(restriction_ids, ${restrictionId}::uuid) end,
           new_briefs_blocked = case when ${add} then new_briefs_blocked or ${flags.newBriefs} else cardinality(array_remove(restriction_ids, ${restrictionId}::uuid)) > 0 and new_briefs_blocked end,
           in_flight_blocked = case when ${add} then in_flight_blocked or ${flags.inFlight} else cardinality(array_remove(restriction_ids, ${restrictionId}::uuid)) > 0 and in_flight_blocked end,
           source_event_id = ${sourceEventId}, updated_at = now()
     where practitioner_id = ${practitionerId} and (${engagementId}::uuid is null or engagement_id = ${engagementId})`;
}

export async function eligibilityWithRestriction(tx: DbTransaction, restrictionId: string): Promise<EligibilityRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`select *, locked_rate_minor::text as locked_rate_minor from work.work_eligibility where ${restrictionId}::uuid = any(restriction_ids)`;
  return rows.map(toRow);
}
