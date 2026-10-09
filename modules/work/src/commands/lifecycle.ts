/**
 * Brief lifecycle commands outside the workspace (15 §3.3, §4.7, §5.4): reservation expiry, returns and voids, and the
 * transitions 16's events drive (`in_review`, `accepted`, `rework_requested`, `not_accepted`, challenge state, item
 * finalised). Work never judges quality: every one of these only follows a decision made elsewhere, and time already
 * logged stays paid (C1, C5).
 */
import { addSeconds, defineCommand, ok, toUuid, type DbTransaction } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { RETURN_CAUSES, VOID_CAUSES } from '../domain/machines';
import { isInWarningWindow, isReservationLapsed } from '../domain/reservation';
import { staleIntervalEnd } from '../domain/work-log';
import { findBrief, findItem, findSubmission, updateBrief } from '../infra/briefs';
import { refreshQueueCounts, setItemStatus } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import { BRIEF_COLUMNS, toBrief, type BriefRow, type RawRow } from '../infra/rows';
import { countingSessionsSeenBefore, findSession } from '../infra/sessions';
import { failNotFound, isStaffWith, isSystemActor, persistEvent, returnBrief, voidBrief, workLogParams } from './_shared';

async function lapsedBriefs(w: DbTransaction, now: string, limit: number): Promise<BriefRow[]> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b
     where b.status in ('reserved','in_progress') and b.reservation_frozen_at is null and b.reserved_until < ${now}
     order by b.reserved_until limit ${limit} for update skip locked`;
  return rows.map(toBrief);
}

/** Job `work.return_expired_reservations` (§4.7): lapsed reservations go back to the queue, their time paid. */
export const ReturnExpiredReservation = defineCommand({
  name: 'work.ReturnExpiredReservation',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ returned: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      let returned = 0;
      for (const brief of await lapsedBriefs(w, ctx.now, input.batchSize)) {
        if (!isReservationLapsed(brief, ctx.now)) continue;
        const r = await returnBrief(ctx, w, brief, 'reservation_expired', false);
        if (!r.ok) return r;
        returned += 1;
      }
      return ok({ returned });
    }),
});

/**
 * Job `work.warn_reservation_expiry`: briefs expiring within `work.reservation_warning_minutes`. The broadcast is a
 * signal only (Realtime, 00 §10); the workspace also warns from its own copy of `reserved_until`, so a missed signal
 * costs nothing. [decided in build] No Realtime port is wired in this release, so the job reports the count only.
 */
export const WarnReservationExpiry = defineCommand({
  name: 'work.WarnReservationExpiry',
  input: z.object({}),
  output: z.object({ warned: z.number().int().nonnegative(), briefIds: z.array(z.uuid()) }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx) => {
    const p = await readNumbers(ctx, ['work.reservation_warning_minutes']);
    if (!p.ok) return p;
    const sql = sqlOf(ctx.tx);
    const rows = await sql<RawRow[]>`
      select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b
       where b.status in ('reserved','in_progress') and b.reservation_frozen_at is null
         and b.reserved_until between ${ctx.now} and ${addSeconds(ctx.now, p.value['work.reservation_warning_minutes'] * 60)}`;
    const briefs = rows.map(toBrief).filter((b) => isInWarningWindow(b, ctx.now, p.value['work.reservation_warning_minutes']));
    return ok({ warned: briefs.length, briefIds: briefs.map((b) => b.id) });
  },
});

/** Job `work.close_stale_counting_intervals` (§4.5 rule 2): silent counting sessions stop at last heartbeat + grace. */
export const CloseStaleCountingIntervals = defineCommand({
  name: 'work.CloseStaleCountingIntervals',
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(200) }),
  output: z.object({ closed: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) => {
    const params = await workLogParams(ctx);
    if (!params.ok) return params;
    const before = addSeconds(ctx.now, -params.value.heartbeatGraceSeconds);
    return ctx.asWriter('work', async (w) => {
      let closed = 0;
      for (const candidate of await countingSessionsSeenBefore(w, before, input.batchSize)) {
        const s = await findSession(w, candidate.id, true);
        if (!s) continue;
        const endAt = staleIntervalEnd(s, params.value.heartbeatGraceSeconds, ctx.now);
        if (endAt === null) continue;
        const r = await persistEvent(w, ctx.now, params.value, s, { type: 'focus_lost', cause: 'heartbeat_timeout', source: 'server', tabId: s.leadTabId, clientMonoMs: null, endAt });
        if (!r.ok) return r;
        closed += 1;
      }
      return ok({ closed });
    });
  },
});

/** work.ReturnBrief (system, §4.15 handlers): back to the queue with its time paid. */
export const ReturnBrief = defineCommand({
  name: 'work.ReturnBrief',
  input: z.object({ briefId: z.uuid(), cause: z.enum(RETURN_CAUSES) }),
  output: z.object({ briefId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const brief = await findBrief(w, input.briefId, true);
      if (!brief) return failNotFound();
      const r = await returnBrief(ctx, w, brief, input.cause, false);
      return r.ok ? ok({ briefId: r.value.id, status: r.value.status }) : r;
    }),
});

/** work.VoidBrief (delivery lead in scope, or system): voided, time paid, submissions kept (17 pays, 16 excludes). */
export const VoidBrief = defineCommand({
  name: 'work.VoidBrief',
  input: z.object({ briefId: z.uuid(), voidCause: z.enum(VOID_CAUSES), reason: z.string().trim().min(1).max(1000).optional() }),
  output: z.object({ briefId: z.uuid(), status: z.literal('voided') }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']) || isSystemActor(actor),
  handler: async (ctx, input) => {
    // Staff see only briefs their grant covers (briefs__select__staff); system reads all.
    const visible = await findBrief(ctx.tx, input.briefId);
    if (!visible) return failNotFound();
    return ctx.asWriter('work', async (w) => {
      const brief = await findBrief(w, input.briefId, true);
      if (!brief) return failNotFound();
      const r = await voidBrief(ctx, w, brief, input.voidCause, { freeTheSlot: input.voidCause !== 'item_withdrawn' });
      if (!r.ok) return r;
      if (ctx.actor.kind === 'staff') {
        await ctx.recordAudit({ action: 'edit', objectType: 'brief', objectId: brief.id, objectRef: brief.ref, labOrgId: brief.labOrgId, subjectPractitionerId: brief.practitionerId, details: { status: 'voided', cause: input.voidCause } });
      }
      return ok({ briefId: brief.id, status: 'voided' as const });
    });
  },
});

/** The brief behind a 16 event, when the event's submission is still the brief's current one ("ignored if not current"). */
async function briefForCurrentSubmission(w: DbTransaction, submissionId: string): Promise<BriefRow | null> {
  const s = await findSubmission(w, toUuid(submissionId));
  if (!s) return null;
  const b = await findBrief(w, s.briefId, true);
  return b && b.currentSubmissionId === s.id ? b : null;
}

const qualityInput = z.object({ submissionId: z.string().min(1) });

/** `quality.submission.sampled` → `submitted → in_review` (out-of-order safe). */
export const MarkBriefInReview = defineCommand({
  name: 'work.MarkBriefInReview',
  input: qualityInput,
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const b = await briefForCurrentSubmission(w, input.submissionId);
      if (!b || b.status !== 'submitted') return ok({ changed: false });
      return ok({ changed: (await updateBrief(w, b.id, ['submitted'], { status: 'in_review' })) !== null });
    }),
});

/** `quality.submission.accepted` → `accepted`, terminal (C5); the only path there. */
export const MarkBriefAccepted = defineCommand({
  name: 'work.MarkBriefAccepted',
  input: qualityInput,
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const b = await briefForCurrentSubmission(w, input.submissionId);
      if (!b || !['submitted', 'in_review', 'rework_requested'].includes(b.status)) return ok({ changed: false });
      return ok({ changed: (await updateBrief(w, b.id, ['submitted', 'in_review', 'rework_requested'], { status: 'accepted', accepted_at: ctx.now })) !== null });
    }),
});

/** `quality.review.rework_requested` → `rework_requested`; rework time is paid (C1) and its window is 16's policy. */
export const MarkBriefRework = defineCommand({
  name: 'work.MarkBriefRework',
  input: qualityInput,
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const b = await briefForCurrentSubmission(w, input.submissionId);
      if (!b || b.status !== 'in_review') return ok({ changed: false });
      return ok({ changed: (await updateBrief(w, b.id, ['in_review'], { status: 'rework_requested' })) !== null });
    }),
});

/**
 * `quality.submission.not_accepted` → `not_accepted` (35 R-039): terminal; the item slot re-queued per required
 * authorings; time already logged stays paid (`pay.submitted_time_payable_policy = on_submission`, 17).
 */
export const MarkBriefNotAccepted = defineCommand({
  name: 'work.MarkBriefNotAccepted',
  input: qualityInput,
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const b = await briefForCurrentSubmission(w, input.submissionId);
      if (!b || !['submitted', 'in_review'].includes(b.status)) return ok({ changed: false });
      const moved = await updateBrief(w, b.id, ['submitted', 'in_review'], { status: 'not_accepted' });
      if (!moved) return ok({ changed: false });
      const item = await findItem(w, b.itemId, true);
      if (item && (item.status === 'authored' || item.status === 'in_work' || item.status === 'queued')) {
        await sqlOf(w)`
          update work.items set authorings_submitted = greatest(authorings_submitted - 1, 0),
                 status = case when status = 'authored' then 'queued' else status end
           where id = ${item.id}`;
      }
      if (b.engagementId) await refreshQueueCounts(w, b.engagementId, ctx.now);
      return ok({ changed: true });
    }),
});

/** `quality.challenge.submitted` / `.decided` → `challenge_state` (display only; the outcome is 16's). */
export const UpdateChallengeState = defineCommand({
  name: 'work.UpdateChallengeState',
  input: z.object({ briefId: z.string().min(1).nullable().default(null), submissionId: z.string().min(1).nullable().default(null), state: z.enum(['open', 'decided']) }),
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      let briefId: string | null = input.briefId ? toUuid(input.briefId) : null;
      if (!briefId && input.submissionId) briefId = (await findSubmission(w, toUuid(input.submissionId)))?.briefId ?? null;
      if (!briefId) return ok({ changed: false });
      const rows = await sqlOf(w)`update work.briefs set challenge_state = ${input.state} where id = ${briefId} returning id`;
      return ok({ changed: rows.length > 0 });
    }),
});

/** `quality.item.finalised` → item `finalised` (no content change). */
export const MarkItemFinalised = defineCommand({
  name: 'work.MarkItemFinalised',
  input: z.object({ itemId: z.string().min(1) }),
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) => ctx.asWriter('work', async (w) => ok({ changed: await setItemStatus(w, toUuid(input.itemId), ['authored'], 'finalised') })),
});

