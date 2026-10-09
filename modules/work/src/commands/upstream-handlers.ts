/**
 * Commands behind Work's event handlers (15 §4.15, §5.4): the `work_eligibility` projection from 14, 18, 25 and 13,
 * and what upstream changes do to reservations and in-flight briefs. Time is always paid: every return closes the
 * session with its time (C1); a step-away from Protected work leaves no skip record and is never scored (C14).
 * Every handler is idempotent (platform consumer receipts) and records the event it applied (`source_event_id`).
 */
import { addSeconds, compareInstants, defineCommand, instantSchema, ok, toUuid, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { unfreezeReservation } from '../domain/reservation';
import { briefsOfPractitioner, findBrief } from '../infra/briefs';
import { eligibilityByPlacement, patchEligibility, setRestrictionOnEligibility, upsertEligibility } from '../infra/eligibility';
import { BRIEF_COLUMNS, toBrief, type BriefRow, type RawRow } from '../infra/rows';
import { findSession, openSessionOf } from '../infra/sessions';
import { callUpstream, StaffingGetPlacement } from '../infra/upstream';
import { isSystemActor, persistEvent, returnBrief, workLogParams } from './_shared';
import type { ReturnCause } from '../domain/machines';

const eventId = z.uuid();
const rate = z.object({ amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/), unit: z.enum(['hour', 'brief', 'item', 'review', 'module']), currency: z.string().regex(/^[A-Z]{3}$/) });
const counted = z.object({ changed: z.number().int().nonnegative() });

function handler<S extends z.ZodRawShape>(name: `work.${string}`, shape: S, run: (ctx: CommandContext, w: DbTransaction, input: z.output<z.ZodObject<S>>) => Promise<number | Result<never>>) {
  return defineCommand({
    name,
    input: z.object(shape),
    output: counted,
    consequential: false,
    authorize: isSystemActor,
    handler: async (ctx, input) =>
      ctx.asWriter('work', async (w) => {
        const r = await run(ctx, w, input as z.output<z.ZodObject<S>>);
        return typeof r === 'number' ? ok({ changed: r }) : r;
      }),
  });
}

/** Returns briefs of a practitioner in the given statuses, optionally on one engagement or Protected only. */
async function returnAll(ctx: CommandContext, w: DbTransaction, briefs: readonly BriefRow[], cause: ReturnCause): Promise<number | Result<never>> {
  let n = 0;
  for (const b of briefs) {
    const locked = await findBrief(w, b.id, true);
    if (!locked || !['reserved', 'in_progress', 'set_aside'].includes(locked.status)) continue;
    const r = await returnBrief(ctx, w, locked, cause, false);
    if (!r.ok) return r;
    n += 1;
  }
  return n;
}

/** `staffing.placement.started`: eligibility active with the locked rate; training and calibration pools open. */
export const UpsertEligibilityFromPlacement = handler(
  'work.UpsertEligibilityFromPlacement',
  { eventId, placementId: z.uuid(), engagementId: z.uuid(), practitionerId: z.uuid(), labOrgId: z.uuid().nullable(), rate: rate.nullable().default(null) },
  async (ctx, w, i) => {
    let lockedRate = i.rate;
    let labOrgId = i.labOrgId;
    if (lockedRate === null || labOrgId === null) {
      const placement = await callUpstream(ctx.query, w, StaffingGetPlacement, { placementId: i.placementId });
      if (placement.ok) {
        lockedRate ??= placement.value.lockedRate;
        labOrgId ??= toUuid(placement.value.labOrgId);
      }
    }
    if (labOrgId === null) return 0;
    await upsertEligibility(w, {
      practitionerId: i.practitionerId,
      engagementId: i.engagementId,
      labOrgId,
      placementId: i.placementId,
      placementStatus: 'active',
      lockedRateMinor: lockedRate?.amountMinor ?? null,
      rateUnit: lockedRate?.unit ?? null,
      currency: lockedRate?.currency ?? null,
      sourceEventId: i.eventId,
    });
    return 1;
  },
);

/** `staffing.placement.ready` (35 R-040): production pools open. */
export const MarkEligibilityReady = handler('work.MarkEligibilityReady', { eventId, placementId: z.uuid(), readyAt: instantSchema }, async (_ctx, w, i) =>
  patchEligibility(w, { placementId: i.placementId }, { ready_at: i.readyAt }, i.eventId),
);

/** `staffing.placement.ending_notice_issued` (35 R-047): reservations allowed until the end date. */
export const SetEligibilityEnd = handler('work.SetEligibilityEnd', { eventId, placementId: z.uuid(), endOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }, async (_ctx, w, i) =>
  patchEligibility(w, { placementId: i.placementId }, { ends_on: i.endOn }, i.eventId),
);

/** `staffing.placement.rate_raised` (X1): new briefs snapshot the higher rate; in-flight snapshots are a floor. */
export const RaiseEligibilityRate = handler('work.RaiseEligibilityRate', { eventId, placementId: z.uuid(), rate: rate.nullable().default(null) }, async (ctx, w, i) => {
  let r = i.rate;
  if (r === null) {
    const placement = await callUpstream(ctx.query, w, StaffingGetPlacement, { placementId: i.placementId });
    r = placement.ok ? placement.value.lockedRate : null;
  }
  if (r === null) return 0;
  const current = await eligibilityByPlacement(w, i.placementId);
  if (current?.lockedRateMinor !== null && current?.lockedRateMinor !== undefined && BigInt(current.lockedRateMinor) >= BigInt(r.amountMinor)) return 0;
  return patchEligibility(w, { placementId: i.placementId }, { locked_rate_minor: r.amountMinor }, i.eventId);
});

/** `staffing.placement.ended`: blocked; every unsubmitted brief returned with its time paid (C1, C2). */
export const EndPlacementWork = handler('work.EndPlacementWork', { eventId, placementId: z.uuid() }, async (ctx, w, i) => {
  await patchEligibility(w, { placementId: i.placementId }, { placement_status: 'ended' }, i.eventId);
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b where b.placement_id = ${i.placementId} and b.status in ('reserved','in_progress','set_aside')`;
  return returnAll(ctx, w, rows.map(toBrief), 'placement_ended');
});

/**
 * `standing.restriction.imposed` (§4.15, 35 R-110): the projection's banner columns, and in-flight handling per the
 * template's `in_flight_policy` (default `finish_and_pay` for scope `new_briefs`, `return_and_pay` for engagement and
 * account). The reservation check itself reads 18 synchronously (35 R-096).
 */
export const ApplyRestrictionToWork = handler(
  'work.ApplyRestrictionToWork',
  { eventId, restrictionId: z.uuid(), practitionerId: z.uuid(), scope: z.string(), engagementId: z.uuid().nullable().default(null), inFlightPolicy: z.enum(['finish_and_pay', 'return_and_pay']).nullable().default(null) },
  async (ctx, w, i) => {
    const scope = i.scope === 'engagement' || i.scope === 'account' ? i.scope : 'new_briefs';
    const policy = i.inFlightPolicy ?? (scope === 'new_briefs' ? 'finish_and_pay' : 'return_and_pay');
    await setRestrictionOnEligibility(w, i.practitionerId, scope === 'engagement' ? i.engagementId : null, i.restrictionId, true, { newBriefs: true, inFlight: policy === 'return_and_pay' }, i.eventId);
    const statuses = policy === 'return_and_pay' ? (['reserved', 'in_progress'] as const) : (['reserved'] as const);
    const briefs = (await briefsOfPractitioner(w, i.practitionerId, statuses)).filter((b) => scope !== 'engagement' || b.engagementId === i.engagementId).filter((b) => b.purpose === 'production');
    return returnAll(ctx, w, briefs, 'restriction');
  },
);

/** `standing.restriction.lifted`: the banner columns cleared; reservations read 18 again on the next attempt. */
export const LiftRestrictionFromWork = handler('work.LiftRestrictionFromWork', { eventId, restrictionId: z.uuid(), practitionerId: z.uuid().nullable().default(null) }, async (_ctx, w, i) => {
  const rows = await sqlOf(w)<{ practitioner_id: string }[]>`select distinct practitioner_id from work.work_eligibility where ${i.restrictionId}::uuid = any(restriction_ids)`;
  for (const r of rows) await setRestrictionOnEligibility(w, r.practitioner_id, null, i.restrictionId, false, { newBriefs: false, inFlight: false }, i.eventId);
  return rows.length;
});

/** `ops.protected.opted_in` / `.settings_changed`. */
export const MarkProtectedOptIn = handler('work.MarkProtectedOptIn', { eventId, practitionerId: z.uuid(), optedIn: z.boolean().default(true) }, async (_ctx, w, i) =>
  patchEligibility(w, { practitionerId: i.practitionerId }, { protected_opted_in: i.optedIn }, i.eventId),
);

/** `ops.protected.cap_reached` (X12): Protected items skipped until the cap period resets; in-flight may finish. */
export const MarkExposureCap = handler('work.MarkExposureCap', { eventId, practitionerId: z.uuid(), resetAt: instantSchema }, async (_ctx, w, i) =>
  patchEligibility(w, { practitionerId: i.practitionerId }, { protected_cap_reached_until: i.resetAt }, i.eventId),
);

/** `ops.protected.stepped_away` (C14): Protected briefs returned, time paid, no skip record, never scored. */
export const ReleaseProtectedBriefs = handler('work.ReleaseProtectedBriefs', { eventId, practitionerId: z.uuid() }, async (ctx, w, i) => {
  await patchEligibility(w, { practitionerId: i.practitionerId }, { protected_opted_in: false }, i.eventId);
  const briefs = (await briefsOfPractitioner(w, i.practitionerId, ['reserved', 'in_progress'])).filter((b) => b.protectedCategory !== null);
  return returnAll(ctx, w, briefs, 'stepped_away');
});

async function engagementsOfProject(w: DbTransaction, projectId: string): Promise<string[]> {
  const rows = await sqlOf(w)<{ engagement_id: string }[]>`select distinct engagement_id from work.items where project_id = ${projectId} and engagement_id is not null`;
  return rows.map((r) => r.engagement_id);
}

/**
 * `labs.project.paused`: reservations frozen (they never expire while paused), open sessions suspended with cause
 * `project_paused`; pay is unaffected.
 */
export const FreezeProjectWork = handler('work.FreezeProjectWork', { eventId, projectId: z.uuid() }, async (ctx, w, i) => {
  const engagements = await engagementsOfProject(w, i.projectId);
  if (engagements.length === 0) return 0;
  await patchEligibility(w, { engagementIds: engagements }, { project_paused: true }, i.eventId);
  const params = await workLogParams(ctx);
  if (!params.ok) return params;
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    update work.briefs b set reservation_frozen_at = ${ctx.now} where b.engagement_id = any(${engagements}) and b.status in ('reserved','in_progress') and b.reservation_frozen_at is null
    returning ${sql.unsafe(BRIEF_COLUMNS)}`;
  for (const b of rows.map(toBrief)) {
    const open = await openSessionOf(w, 'brief', b.id, true);
    if (open && open.countingSince !== null) {
      const r = await persistEvent(w, ctx.now, params.value, open, { type: 'focus_lost', cause: 'project_paused', source: 'system', tabId: open.leadTabId, clientMonoMs: null, endAt: ctx.now });
      if (!r.ok) return r;
    }
  }
  return rows.length;
});

/** `labs.project.resumed`: reservations unfrozen and shifted by the paused duration (§4.7). */
export const UnfreezeProjectWork = handler('work.UnfreezeProjectWork', { eventId, projectId: z.uuid() }, async (ctx, w, i) => {
  const engagements = await engagementsOfProject(w, i.projectId);
  if (engagements.length === 0) return 0;
  await patchEligibility(w, { engagementIds: engagements }, { project_paused: false }, i.eventId);
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b where b.engagement_id = any(${engagements}) and b.reservation_frozen_at is not null for update`;
  for (const b of rows.map(toBrief)) {
    const until = unfreezeReservation(b.reservedUntil, b.reservationFrozenAt as never, ctx.now);
    await sql`update work.briefs set reservation_frozen_at = null, reserved_until = ${until} where id = ${b.id}`;
  }
  return rows.length;
});

/** `ops.protective_lock.applied` / `.released` (35 R-043): reservations suspended; in-flight briefs keep their time. */
export const SuspendReservationsForLock = handler('work.SuspendReservationsForLock', { eventId, practitionerId: z.uuid(), active: z.boolean() }, async (_ctx, w, i) =>
  patchEligibility(w, { practitionerId: i.practitionerId }, { protective_lock_active: i.active }, i.eventId),
);

/**
 * `quality.referee.status_changed`, `ops.protected.settings_changed`, `profile.credential.expired` (35 R-047): the
 * engagement requirements are the owners'; Work re-reads them at the next reservation (18 synchronously, 14 when the
 * projection is stale), so here the rows are only marked as re-checked. In-flight briefs finish and are paid.
 */
export const RecheckEligibility = handler('work.RecheckEligibility', { eventId, practitionerId: z.uuid().nullable().default(null) }, async (_ctx, w, i) => {
  if (i.practitionerId === null) return 0;
  const rows = await sqlOf(w)`update work.work_eligibility set updated_at = to_timestamp(0), source_event_id = ${i.eventId} where practitioner_id = ${i.practitionerId} returning id`;
  return rows.length;
});

/** `platform.maintenance_window.changed` (D-58, 35 R-047): reservation expiries inside the window move past it. */
export const ShiftDeadlinesForMaintenance = handler('work.ShiftDeadlinesForMaintenance', { eventId, startsAt: instantSchema, endsAt: instantSchema, shiftSeconds: z.number().int().nonnegative() }, async (_ctx, w, i) => {
  if (compareInstants(i.endsAt, i.startsAt) <= 0) return 0;
  const shift = Math.max(i.shiftSeconds, 0);
  const rows = await sqlOf(w)`
    update work.briefs set reserved_until = greatest(reserved_until + make_interval(secs => ${shift}), ${addSeconds(i.endsAt, 0)}::timestamptz)
     where status in ('reserved','in_progress') and reserved_until >= ${i.startsAt} and reserved_until < ${i.endsAt} returning id`;
  return rows.length;
});

/** `labs.engagement.closed`: remaining queued items stay, no new reservations, configurations retirable. */
export const CloseEngagementQueue = handler('work.CloseEngagementQueue', { eventId, engagementId: z.uuid() }, async (_ctx, w, i) =>
  patchEligibility(w, { engagementIds: [i.engagementId] }, { placement_status: 'ended' }, i.eventId),
);

/** `pay.pay_line.accrued` (source `work_session`): the session's cycle cutoff ends the correction window. */
export const RecordCycleCutoff = handler('work.RecordCycleCutoff', { eventId, sourceType: z.string(), sourceId: z.uuid(), cutoffAt: instantSchema }, async (_ctx, w, i) => {
  if (i.sourceType !== 'work_session') return 0;
  const s = await findSession(w, i.sourceId);
  if (!s) return 0;
  await sqlOf(w)`update work.work_sessions set pay_cycle_cutoff_at = ${i.cutoffAt} where id = ${s.id}`;
  return 1;
});

/**
 * `iam.account_deletion.completed` (00 §8.3): personal working text is erased; pseudonymous ledgers stay. Drafts are
 * deleted and problem-report descriptions replaced. [decided in build] `work_log_notes` deletion needs
 * `app_retention` (15 §6.2), which the command context does not expose; it is left to 26's retention executor and
 * reported. Time-correction reasons are immutable by guard and stay with the pay record (D-08).
 */
export const EraseWorkPersonalData = handler('work.EraseWorkPersonalData', { eventId, practitionerId: z.uuid() }, async (_ctx, w, i) => {
  const sql = sqlOf(w);
  const drafts = await sql<{ brief_id: string }[]>`select brief_id from work.brief_drafts where practitioner_id = ${i.practitionerId}`;
  for (const d of drafts) {
    await sql`delete from work.brief_draft_answers where brief_id = ${d.brief_id}`;
    await sql`delete from work.brief_drafts where brief_id = ${d.brief_id}`;
  }
  const reports = await sql`update work.problem_reports set description = case when description is null then null else 'erased' end where reporter_practitioner_id = ${i.practitionerId} returning id`;
  return drafts.length + reports.length;
});

