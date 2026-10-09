/**
 * Work log commands (15 §4.5; W-01–W-05, E-12, E-21): client events, heartbeats, pause and resume, "Add time" and
 * content-free process evidence. Only the published C9 list is accepted: an event type, a cause, the tab's monotonic
 * clock and the device time for display. Never content, keys, positions or counts (D-06).
 */
import { compareInstants, defineCommand, fail, instantSchema, ok, webCryptoRandom, type CommandContext, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { PROCESS_EVENT_TYPES } from '../domain/policy';
import { slideReservation } from '../domain/reservation';
import { CLIENT_CAUSES, CLIENT_EVENT_TYPES, liveSeconds, startsCounting, type ClientEventType, type WorkLogCause } from '../domain/work-log';
import { slideBriefReservation, touchLease, findBrief } from '../infra/briefs';
import { noteThresholdMinutes, readNumbers } from '../infra/parameters';
import { insertProcessEvent } from '../infra/records';
import type { SessionRow } from '../infra/rows';
import { eventExists, findSession, insertNote, setLeadTab, touchHeartbeat } from '../infra/sessions';
import { endOtherCounting, failNotFound, gapFor, isPractitioner, noteHash, persistEvent, practitionerIdOf, workLogParams } from './_shared';

export const clientEventSchema = z.object({
  clientEventId: z.uuid(),
  type: z.enum(CLIENT_EVENT_TYPES),
  cause: z.enum(['manual', 'tab_hidden', 'window_blur', 'idle', 'offline', 'session_expired', 'protected_reveal_pending', 'hold_gap', 'offline_gap']).nullable().default(null),
  clientOccurredAt: instantSchema.nullable().default(null),
  clientMonoMs: z.number().int().nonnegative().nullable().default(null),
  seconds: z.number().int().positive().optional(),
  refersToGapFrom: instantSchema.nullable().optional(),
  note: z.string().min(1).max(280).optional(),
});
export type ClientEventInput = z.infer<typeof clientEventSchema>;

const meterOutput = z.object({
  sessionId: z.uuid(),
  meterState: z.enum(['running', 'paused', 'held', 'unfocused', 'suspended', 'stopped']),
  loggedSeconds: z.number().int().nonnegative(),
  totalSeconds: z.number().int().nonnegative(),
  countingSince: z.string().nullable(),
  uncountedSince: z.string().nullable(),
});

const meterOf = (s: SessionRow, now: Instant) => ({
  sessionId: s.id,
  meterState: s.meterState,
  loggedSeconds: s.loggedSeconds,
  totalSeconds: liveSeconds(s, now),
  countingSince: s.countingSince,
  uncountedSince: s.uncountedSince,
});

/** The session, readable by its practitioner (RLS owner), locked for the write. */
async function ownSession(ctx: CommandContext, w: DbTransaction, sessionId: string): Promise<SessionRow | null> {
  const visible = await findSession(ctx.tx, sessionId);
  if (!visible || visible.practitionerId !== practitionerIdOf(ctx)) return null;
  return findSession(w, sessionId, true);
}

export type EventOutcome = 'applied' | 'duplicate' | 'refused';

/**
 * Records one client event on a locked session: idempotent per `client_event_id`, lease-gated for counting events,
 * other counting sessions ended first (I5), "Add time" bounded by its gap (I18) with the optional note stored in the
 * erasable companion, and the reservation slid on counting activity (§4.7).
 */
export async function recordClientEvent(
  ctx: CommandContext,
  w: DbTransaction,
  session: SessionRow,
  tabId: string,
  e: ClientEventInput,
  deliveredLate: boolean,
): Promise<Result<{ session: SessionRow; outcome: EventOutcome }>> {
  if (!(CLIENT_CAUSES[e.type as ClientEventType] as readonly (string | null)[]).includes(e.cause)) {
    return fail({ ...WORK_ERRORS.eventTypeUnknown, details: { type: e.type, cause: e.cause ?? 'none' } });
  }
  if (await eventExists(w, session.id, e.clientEventId)) return ok({ session, outcome: 'duplicate' });
  const params = await workLogParams(ctx);
  if (!params.ok) return params;

  // Review, training and calibration sessions have no draft lease: the first tab that sends an event leads.
  let s = session;
  if (s.subjectType !== 'brief' && s.leadTabId === null && s.status === 'open') {
    await setLeadTab(w, s.id, tabId);
    s = { ...s, leadTabId: tabId };
  }

  let noteSha256: string | null = null;
  if (e.type === 'time_added') {
    const threshold = await noteThresholdMinutes(ctx);
    if (threshold !== null && (e.seconds ?? 0) > threshold * 60 && !e.note) return fail(WORK_ERRORS.noteRequired);
    if (e.note) {
      const salt = webCryptoRandom.bytes(16);
      noteSha256 = await insertNote(w, s.practitionerId, e.note, salt, await noteHash(e.note, salt));
    }
  }

  if (startsCounting(e.type)) await endOtherCounting(w, ctx.now, params.value, s.practitionerId, s.id);

  const gap = e.type === 'time_added' ? await gapFor(w, s.id, e.refersToGapFrom ?? null) : null;
  const persisted = await persistEvent(
    w,
    ctx.now,
    params.value,
    s,
    {
      type: e.type,
      cause: e.cause as WorkLogCause | null,
      source: 'client',
      tabId,
      clientMonoMs: e.clientMonoMs,
      deliveredLate,
      ...(e.seconds !== undefined ? { seconds: e.seconds } : {}),
      refersToGapFrom: e.type === 'time_added' ? (gap?.from ?? e.refersToGapFrom ?? null) : null,
    },
    { clientEventId: e.clientEventId, clientOccurredAt: e.clientOccurredAt, noteSha256 },
    gap,
  );
  if (!persisted.ok) return persisted;

  if (startsCounting(e.type) && s.briefId !== null) {
    const p = await readNumbers(ctx, ['work.reservation_window_minutes']);
    if (!p.ok) return p;
    await slideBriefReservation(w, s.briefId, ctx.now, slideReservation(ctx.now, p.value['work.reservation_window_minutes']));
  }
  return ok({ session: persisted.value, outcome: 'applied' });
}

export const RecordWorkLogEvent = defineCommand({
  name: 'work.RecordWorkLogEvent',
  input: z.object({ sessionId: z.uuid(), tabId: z.uuid(), events: z.array(clientEventSchema).min(1).max(50) }),
  output: meterOutput.extend({ results: z.array(z.object({ clientEventId: z.uuid(), status: z.enum(['applied', 'duplicate']) })) }),
  consequential: false,
  errors: [WORK_ERRORS.leaseLost.code, WORK_ERRORS.eventTypeUnknown.code, WORK_ERRORS.sessionClosed.code, WORK_ERRORS.timeAddedExceedsGap.code, WORK_ERRORS.noteRequired.code],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      let session = await ownSession(ctx, w, input.sessionId);
      if (!session) return failNotFound();
      const results: { clientEventId: string; status: 'applied' | 'duplicate' }[] = [];
      for (const e of input.events) {
        const r = await recordClientEvent(ctx, w, session, input.tabId, e, false);
        if (!r.ok) return r;
        session = r.value.session;
        results.push({ clientEventId: e.clientEventId, status: r.value.outcome === 'duplicate' ? 'duplicate' : 'applied' });
      }
      return ok({ ...meterOf(session, ctx.now), results });
    }),
});

const singleEvent = z.object({ sessionId: z.uuid(), tabId: z.uuid(), clientEventId: z.uuid(), clientMonoMs: z.number().int().nonnegative().nullable().default(null), clientOccurredAt: instantSchema.nullable().default(null) });

function single(name: 'work.PauseWorkLog' | 'work.ResumeWorkLog', type: 'paused' | 'resumed') {
  return defineCommand({
    name,
    input: singleEvent,
    output: meterOutput,
    consequential: false,
    errors: [WORK_ERRORS.sessionClosed.code, WORK_ERRORS.leaseLost.code],
    authorize: isPractitioner,
    handler: async (ctx, input) =>
      ctx.asWriter('work', async (w) => {
        const session = await ownSession(ctx, w, input.sessionId);
        if (!session) return failNotFound();
        const r = await recordClientEvent(ctx, w, session, input.tabId, { clientEventId: input.clientEventId, type, cause: 'manual', clientMonoMs: input.clientMonoMs, clientOccurredAt: input.clientOccurredAt }, false);
        return r.ok ? ok(meterOf(r.value.session, ctx.now)) : r;
      }),
  });
}

/** `⏸` / `Alt+P` (W §0.4): pausing never ends or reassigns the brief within its reservation. */
export const PauseWorkLog = single('work.PauseWorkLog', 'paused');
export const ResumeWorkLog = single('work.ResumeWorkLog', 'resumed');

/** "Add time" after a hold, an unfocus or an offline spell (C1, I18): up to the server-measured gap. */
export const AddHeldTime = defineCommand({
  name: 'work.AddHeldTime',
  input: z.object({
    sessionId: z.uuid(),
    tabId: z.uuid(),
    clientEventId: z.uuid(),
    seconds: z.number().int().positive(),
    gapFrom: instantSchema.nullable().default(null),
    cause: z.enum(['hold_gap', 'offline_gap', 'manual']).default('hold_gap'),
    note: z.string().trim().min(1).max(280).optional(),
  }),
  output: meterOutput,
  consequential: false,
  errors: [WORK_ERRORS.timeAddedExceedsGap.code, WORK_ERRORS.noteRequired.code, WORK_ERRORS.sessionClosed.code],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const session = await ownSession(ctx, w, input.sessionId);
      if (!session) return failNotFound();
      const r = await recordClientEvent(
        ctx,
        w,
        session,
        input.tabId,
        { clientEventId: input.clientEventId, type: 'time_added', cause: input.cause, clientMonoMs: null, clientOccurredAt: null, seconds: input.seconds, refersToGapFrom: input.gapFrom, ...(input.note ? { note: input.note } : {}) },
        false,
      );
      return r.ok ? ok(meterOf(r.value.session, ctx.now)) : r;
    }),
});

/**
 * Liveness while counting (§4.5 rule 2): moves `last_heartbeat_at`, refreshes the lease and slides the reservation.
 * Not stored as an event. A tab that lost the lease is told so (409 LEASE_LOST) and becomes read-only.
 */
export const RecordHeartbeat = defineCommand({
  name: 'work.RecordHeartbeat',
  input: z.object({ sessionId: z.uuid(), tabId: z.uuid(), clientMonoMs: z.number().int().nonnegative().nullable().default(null), visible: z.boolean().default(true) }),
  output: meterOutput.extend({ reservedUntil: z.string().nullable() }),
  consequential: false,
  errors: [WORK_ERRORS.leaseLost.code],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const session = await ownSession(ctx, w, input.sessionId);
      if (!session) return failNotFound();
      if (session.status === 'open' && session.leadTabId !== null && session.leadTabId !== input.tabId) return fail(WORK_ERRORS.leaseLost);
      let reservedUntil: string | null = null;
      if (session.status === 'open' && session.countingSince !== null && input.visible) {
        await touchHeartbeat(w, session.id, ctx.now);
        if (session.briefId !== null) {
          await touchLease(w, session.briefId, input.tabId, ctx.now);
          const p = await readNumbers(ctx, ['work.reservation_window_minutes']);
          if (!p.ok) return p;
          await slideBriefReservation(w, session.briefId, ctx.now, slideReservation(ctx.now, p.value['work.reservation_window_minutes']));
        }
      }
      if (session.briefId !== null) reservedUntil = (await findBrief(w, session.briefId))?.reservedUntil ?? null;
      const s = session.countingSince !== null && input.visible ? { ...session, lastHeartbeatAt: ctx.now } : session;
      return ok({ ...meterOf(s, ctx.now), reservedUntil });
    }),
});

/**
 * Content-free process evidence for authenticity (C16, A-15): sizes, never content. Paste-size rows are refused
 * while flag `work.paste_event_logging` is off (D-06); critic events only while `work.code_critic` is on.
 */
export const RecordProcessEvent = defineCommand({
  name: 'work.RecordProcessEvent',
  input: z.object({
    sessionId: z.uuid(),
    tabId: z.uuid(),
    clientEventId: z.uuid(),
    type: z.enum(PROCESS_EVENT_TYPES),
    questionKey: z.string().regex(/^[a-z0-9_.-]{1,64}$/).nullable().default(null),
    charCount: z.number().int().nonnegative().nullable().default(null),
    outcome: z.enum(['pass', 'fail', 'error', 'timeout']).nullable().default(null),
    criticNoteId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().default(null),
  }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  errors: [WORK_ERRORS.processEventDisabled.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const flags = await ctx.flags.evaluate(['work.paste_event_logging', 'work.code_critic']);
    if (input.type === 'paste' && flags['work.paste_event_logging'] !== true) return fail(WORK_ERRORS.processEventDisabled);
    if (input.type.startsWith('critic_') && flags['work.code_critic'] !== true) return fail(WORK_ERRORS.processEventDisabled);
    return ctx.asWriter('work', async (w) => {
      const session = await ownSession(ctx, w, input.sessionId);
      if (!session || session.briefId === null) return failNotFound();
      if (session.leadTabId !== null && session.leadTabId !== input.tabId) return fail(WORK_ERRORS.leaseLost);
      const id = await insertProcessEvent(w, {
        sessionId: session.id,
        briefId: session.briefId,
        labOrgId: session.labOrgId,
        practitionerId: session.practitionerId,
        type: input.type,
        questionKey: input.questionKey,
        charCount: input.type === 'paste' ? input.charCount : null,
        outcome: input.type === 'code_run' ? (input.outcome ?? 'error') : null,
        criticNoteId: input.type === 'critic_note_shown' || input.type === 'critic_note_dismissed' ? input.criticNoteId : null,
        occurredAt: ctx.now,
        clientEventId: input.clientEventId,
      });
      return ok({ recorded: id !== null });
    });
  },
});

export const isAfter = (a: Instant, b: Instant): boolean => compareInstants(a, b) > 0;
