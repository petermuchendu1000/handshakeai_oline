/**
 * The Work log (15 §3.6, §4.5): output-based, no-spyware time on an open brief (C1, C9). Pure functions over a
 * session's state and its append-only events; the same meter transition drives live ingestion (`applyEvent`)
 * and the nightly reconcile (`foldEvents`, I6), so the projection and the ledger cannot drift.
 *
 * What a client may send is the closed C9 list: an event type, a cause, the tab's monotonic clock and the device
 * wall clock for display. Never a key, a position, a target, content or a count (D-06).
 *
 * Rules enforced here:
 *   I7  a counted interval is min(client monotonic delta, server-observed span + skew tolerance); a late
 *       (offline-flushed) event counts no time past the last heartbeat + heartbeat timeout;
 *   I8  no event removes time; `time_added` and `outage_credit` only add, and only positive seconds;
 *   I18 "Add time" never exceeds the server-measured uncounted gap it refers to, less what was already added or
 *       credited for that gap;
 *   I5  only the lease-holding tab starts counting (the at-most-one-counting-session-per-practitioner part is
 *       the caller's: it ends the other session first, cause `other_session_focused`).
 */
import { addSeconds, compareInstants, secondsBetween, type Instant } from '@pantheons/kernel';

export const WORK_LOG_EVENT_TYPES = [
  'opened',
  'focus_gained',
  'focus_lost',
  'paused',
  'resumed',
  'held_idle',
  'time_added',
  'submitted',
  'closed',
  'outage_credit',
] as const;
export type WorkLogEventType = (typeof WORK_LOG_EVENT_TYPES)[number];

export const WORK_LOG_CAUSES = [
  'manual',
  'tab_hidden',
  'window_blur',
  'idle',
  'offline',
  'heartbeat_timeout',
  'lease_lost',
  'other_session_focused',
  'session_expired',
  'project_paused',
  'protected_reveal_pending',
  'hold_gap',
  'offline_gap',
  'incident',
  'system',
] as const;
export type WorkLogCause = (typeof WORK_LOG_CAUSES)[number];

export const METER_STATES = ['running', 'paused', 'held', 'unfocused', 'suspended', 'stopped'] as const;
export type MeterState = (typeof METER_STATES)[number];

/** Event types a browser tab may send (the rest are appended by commands and jobs). */
export const CLIENT_EVENT_TYPES = ['opened', 'focus_gained', 'focus_lost', 'paused', 'resumed', 'held_idle', 'time_added'] as const;
export type ClientEventType = (typeof CLIENT_EVENT_TYPES)[number];

/** Causes a client may give per type; server-only causes (`heartbeat_timeout`, `lease_lost`, …) are not in it. */
export const CLIENT_CAUSES: Readonly<Record<ClientEventType, readonly (WorkLogCause | null)[]>> = {
  opened: [null, 'manual'],
  focus_gained: [null, 'manual'],
  focus_lost: ['tab_hidden', 'window_blur', 'offline', 'session_expired', 'protected_reveal_pending'],
  paused: ['manual'],
  resumed: [null, 'manual'],
  held_idle: ['idle'],
  time_added: ['hold_gap', 'offline_gap', 'manual'],
};

const STARTS = new Set<WorkLogEventType>(['opened', 'focus_gained', 'resumed']);
const ENDS = new Set<WorkLogEventType>(['focus_lost', 'paused', 'held_idle', 'submitted', 'closed']);
const SUSPENDING_CAUSES = new Set<WorkLogCause>(['offline', 'lease_lost', 'session_expired', 'project_paused', 'heartbeat_timeout']);

export function startsCounting(type: WorkLogEventType): boolean {
  return STARTS.has(type);
}
export function endsCounting(type: WorkLogEventType): boolean {
  return ENDS.has(type);
}

/** The meter state after an event (§3.6 table). `null` means "no change". */
export function meterAfter(current: MeterState, type: WorkLogEventType, cause: WorkLogCause | null): MeterState | null {
  if (current === 'stopped') return null;
  switch (type) {
    case 'opened':
      return 'running';
    case 'resumed':
      return 'running';
    case 'focus_gained':
      // An explicit pause is ended only by `resumed` (the ⏸ button / Alt+P), never by focus coming back.
      return current === 'paused' ? null : 'running';
    case 'paused':
      return 'paused';
    case 'held_idle':
      return current === 'running' ? 'held' : null;
    case 'focus_lost':
      if (cause !== null && SUSPENDING_CAUSES.has(cause)) return current === 'paused' ? null : 'suspended';
      return current === 'running' ? 'unfocused' : null;
    case 'submitted':
    case 'closed':
      return 'stopped';
    default:
      return null;
  }
}

export interface SessionState {
  readonly status: 'open' | 'closed';
  readonly meterState: MeterState;
  readonly leadTabId: string | null;
  readonly countingSince: Instant | null;
  readonly countingSinceMonoMs: number | null;
  readonly lastHeartbeatAt: Instant | null;
  readonly uncountedSince: Instant | null;
  readonly loggedSeconds: number;
  readonly pausedSeconds: number;
  readonly heldSeconds: number;
  readonly addedSeconds: number;
  readonly outageCreditSeconds: number;
}

export interface WorkLogParams {
  /** `work.heartbeat_timeout_seconds` (150). */
  readonly heartbeatTimeoutSeconds: number;
  /** `work.clock_skew_tolerance_seconds` (5). */
  readonly skewToleranceSeconds: number;
}

export interface IncomingEvent {
  readonly type: WorkLogEventType;
  readonly cause: WorkLogCause | null;
  readonly source: 'client' | 'server' | 'system';
  readonly tabId: string | null;
  /** Tab monotonic clock (`performance.now()`), client events only. */
  readonly clientMonoMs: number | null;
  /** Server/system events that end counting give the instant counting ends (e.g. last heartbeat + grace). */
  readonly endAt?: Instant;
  /** Delivered from an offline queue (`/sync`): the server cannot vouch for presence after the last heartbeat. */
  readonly deliveredLate?: boolean;
  readonly seconds?: number;
  readonly refersToGapFrom?: Instant | null;
}

/** An uncounted gap of a session: from the instant counting ended to the instant it started again (or now). */
export interface Gap {
  readonly from: Instant;
  readonly to: Instant | null;
  /** The event that opened the gap. */
  readonly openedBy: WorkLogEventType;
  readonly cause: WorkLogCause | null;
  /** Seconds already added (`time_added`) or credited (`outage_credit`) for this gap. */
  readonly filledSeconds: number;
}

export type ApplyRefusal = 'LEASE_LOST' | 'SESSION_CLOSED' | 'EVENT_TYPE_UNKNOWN' | 'TIME_ADDED_EXCEEDS_GAP';

export type Applied =
  | { readonly ok: true; readonly session: SessionState; readonly occurredAt: Instant; readonly countedSeconds: number }
  | { readonly ok: false; readonly reason: ApplyRefusal; readonly details?: Record<string, unknown> };

function maxInstant(a: Instant, b: Instant): Instant {
  return compareInstants(a, b) >= 0 ? a : b;
}
function minInstant(a: Instant, b: Instant): Instant {
  return compareInstants(a, b) <= 0 ? a : b;
}

/**
 * Seconds counted for the interval that ends now (I7). Client events: the smaller of the tab's monotonic delta
 * and the server-observed span plus skew tolerance; a late event's span stops at the last heartbeat plus the
 * heartbeat timeout. Server events: up to their `endAt`, never past now. Whole seconds, never negative.
 */
export function countedSeconds(session: SessionState, e: IncomingEvent, now: Instant, p: WorkLogParams): number {
  if (session.countingSince === null) return 0;
  const since = session.countingSince;
  const lastSeen = session.lastHeartbeatAt === null ? since : maxInstant(session.lastHeartbeatAt, since);
  const presenceLimit = addSeconds(lastSeen, p.heartbeatTimeoutSeconds);
  if (e.source !== 'client') {
    const end = minInstant(e.endAt ?? now, now);
    return Math.max(0, Math.floor(secondsBetween(since, maxInstant(end, since))));
  }
  const late = e.deliveredLate === true || compareInstants(presenceLimit, now) < 0;
  const serverEnd = late ? minInstant(presenceLimit, now) : now;
  const serverBound = secondsBetween(since, maxInstant(serverEnd, since)) + p.skewToleranceSeconds;
  const clientDelta =
    e.clientMonoMs === null || session.countingSinceMonoMs === null ? serverBound : (e.clientMonoMs - session.countingSinceMonoMs) / 1000;
  const counted = Math.min(clientDelta, serverBound, secondsBetween(since, now) + p.skewToleranceSeconds);
  return Math.max(0, Math.floor(counted));
}

/**
 * Applies one event to an open session (§4.5 algorithm). `gap` is the server-measured gap a `time_added` refers
 * to (from `gapsOf`); `seconds` of `outage_credit` are decided by `CreditOutageTime` and only bounded here.
 */
export function applyEvent(session: SessionState, e: IncomingEvent, now: Instant, p: WorkLogParams, gap: Gap | null = null): Applied {
  if (!(WORK_LOG_EVENT_TYPES as readonly string[]).includes(e.type)) return { ok: false, reason: 'EVENT_TYPE_UNKNOWN' };
  if (session.status === 'closed' && e.type !== 'outage_credit') return { ok: false, reason: 'SESSION_CLOSED' };
  if (e.source === 'client' && (startsCounting(e.type) || e.type === 'time_added') && e.tabId !== session.leadTabId) {
    return { ok: false, reason: 'LEASE_LOST' };
  }

  if (e.type === 'time_added' || e.type === 'outage_credit') {
    const seconds = e.seconds ?? 0;
    if (!Number.isInteger(seconds) || seconds <= 0) return { ok: false, reason: 'TIME_ADDED_EXCEEDS_GAP', details: { seconds } };
    if (e.type === 'time_added') {
      if (gap === null) return { ok: false, reason: 'TIME_ADDED_EXCEEDS_GAP', details: { gap: null } };
      const available = unfilledGapSeconds(gap, now);
      if (seconds > available) return { ok: false, reason: 'TIME_ADDED_EXCEEDS_GAP', details: { available } };
      return { ok: true, session: { ...session, addedSeconds: session.addedSeconds + seconds }, occurredAt: now, countedSeconds: 0 };
    }
    return { ok: true, session: { ...session, outageCreditSeconds: session.outageCreditSeconds + seconds }, occurredAt: now, countedSeconds: 0 };
  }

  const next = meterAfter(session.meterState, e.type, e.cause);
  let s: SessionState = session;
  let occurredAt = now;
  let counted = 0;

  if (endsCounting(e.type) && s.countingSince !== null) {
    counted = countedSeconds(s, e, now, p);
    const end = addSeconds(s.countingSince, counted);
    occurredAt = end;
    s = { ...s, loggedSeconds: s.loggedSeconds + counted, countingSince: null, countingSinceMonoMs: null, uncountedSince: end };
  } else if ((e.type === 'submitted' || e.type === 'closed') && s.uncountedSince !== null) {
    // Closing inside a gap: the gap ends at the close (fold symmetry, I6).
    s = accrueGap(s, now);
  }

  if (startsCounting(e.type) && next === 'running' && s.countingSince === null) {
    s = accrueGap(s, now);
    s = { ...s, countingSince: now, countingSinceMonoMs: e.clientMonoMs, uncountedSince: null, lastHeartbeatAt: now };
  }

  if (next !== null) s = { ...s, meterState: next };
  if (e.type === 'submitted' || e.type === 'closed') s = { ...s, status: 'closed', meterState: 'stopped', countingSince: null, countingSinceMonoMs: null };
  return { ok: true, session: s, occurredAt, countedSeconds: counted };
}

function accrueGap(s: SessionState, now: Instant): SessionState {
  if (s.uncountedSince === null) return s;
  const gap = Math.max(0, Math.floor(secondsBetween(s.uncountedSince, maxInstant(now, s.uncountedSince))));
  return s.meterState === 'paused'
    ? { ...s, pausedSeconds: s.pausedSeconds + gap, uncountedSince: null }
    : { ...s, heldSeconds: s.heldSeconds + gap, uncountedSince: null };
}

/** Seconds of a gap not yet added or credited (I18). An open gap runs to now. */
export function unfilledGapSeconds(gap: Gap, now: Instant): number {
  const end = gap.to ?? now;
  const span = Math.max(0, Math.floor(secondsBetween(gap.from, maxInstant(end, gap.from))));
  return Math.max(0, span - gap.filledSeconds);
}

/** A recorded Work log event as the ledger holds it. */
export interface RecordedEvent {
  readonly type: WorkLogEventType;
  readonly cause: WorkLogCause | null;
  readonly occurredAt: Instant;
  readonly seconds: number | null;
  readonly refersToGapFrom: Instant | null;
}

export interface FoldedTotals {
  readonly loggedSeconds: number;
  readonly pausedSeconds: number;
  readonly heldSeconds: number;
  readonly addedSeconds: number;
  readonly outageCreditSeconds: number;
  readonly meterState: MeterState;
  readonly countingSince: Instant | null;
  readonly gaps: readonly Gap[];
}

/**
 * Rebuilds a session's totals from its events (I6, `work.reconcile_work_log`), using the same meter transition as
 * live ingestion: a counted interval runs from the event that started counting to the event that ended it (whose
 * `occurred_at` is the server-adjusted end), and a gap from that end to the next start or the close.
 */
export function foldEvents(events: readonly RecordedEvent[]): FoldedTotals {
  let meter: MeterState = 'running';
  let started = false;
  let countingSince: Instant | null = null;
  let gapFrom: Instant | null = null;
  let gapOpenedBy: WorkLogEventType = 'focus_lost';
  let gapCause: WorkLogCause | null = null;
  let logged = 0;
  let paused = 0;
  let held = 0;
  let added = 0;
  let credited = 0;
  const gaps: { from: Instant; to: Instant | null; openedBy: WorkLogEventType; cause: WorkLogCause | null }[] = [];
  const filled = new Map<string, number>();

  const closeGap = (at: Instant) => {
    if (gapFrom === null) return;
    const span = Math.max(0, Math.floor(secondsBetween(gapFrom, maxInstant(at, gapFrom))));
    if (meter === 'paused') paused += span;
    else held += span;
    const last = gaps.at(-1);
    if (last && last.from === gapFrom) last.to = at;
    gapFrom = null;
  };

  for (const e of events) {
    if (e.type === 'time_added' || e.type === 'outage_credit') {
      const sec = e.seconds ?? 0;
      if (e.type === 'time_added') added += sec;
      else credited += sec;
      if (e.refersToGapFrom !== null) filled.set(e.refersToGapFrom, (filled.get(e.refersToGapFrom) ?? 0) + sec);
      continue;
    }
    const next = meterAfter(meter, e.type, e.cause);
    if (endsCounting(e.type) && countingSince !== null) {
      logged += Math.max(0, Math.floor(secondsBetween(countingSince, maxInstant(e.occurredAt, countingSince))));
      countingSince = null;
      gapFrom = e.occurredAt;
      gapOpenedBy = e.type;
      gapCause = e.cause;
      if (e.type !== 'submitted' && e.type !== 'closed') gaps.push({ from: gapFrom, to: null, openedBy: gapOpenedBy, cause: gapCause });
      else gapFrom = null;
    } else if ((e.type === 'submitted' || e.type === 'closed') && gapFrom !== null) {
      closeGap(e.occurredAt);
    }
    if (startsCounting(e.type) && next === 'running' && countingSince === null && (e.type !== 'opened' || !started)) {
      closeGap(e.occurredAt);
      countingSince = e.occurredAt;
    }
    if (e.type === 'opened') started = true;
    if (next !== null) meter = next;
  }

  return {
    loggedSeconds: logged,
    pausedSeconds: paused,
    heldSeconds: held,
    addedSeconds: added,
    outageCreditSeconds: credited,
    meterState: meter,
    countingSince,
    gaps: gaps.map((g) => ({ ...g, filledSeconds: filled.get(g.from) ?? 0 })),
  };
}

/** The gap a `time_added` or outage credit refers to, by its start instant. */
export function findGap(events: readonly RecordedEvent[], from: Instant): Gap | null {
  return foldEvents(events).gaps.find((g) => g.from === from) ?? null;
}

/** The latest gap (the one "Add time" is offered for after a hold, an unfocus or an offline spell). */
export function latestGap(events: readonly RecordedEvent[]): Gap | null {
  return foldEvents(events).gaps.at(-1) ?? null;
}

/** Total the session pays as focused time: counted + added + credited (35 R-051 `focused_seconds` + credit). */
export function sessionTotalSeconds(s: Pick<SessionState, 'loggedSeconds' | 'addedSeconds' | 'outageCreditSeconds'>): number {
  return s.loggedSeconds + s.addedSeconds + s.outageCreditSeconds;
}

/**
 * The live meter value for display: the stored total plus the running interval so far (server view). The UI
 * never counts down and never shows red (P5); this is display only, the ledger is the events.
 */
export function liveSeconds(s: SessionState, now: Instant): number {
  const running = s.countingSince === null ? 0 : Math.max(0, Math.floor(secondsBetween(s.countingSince, maxInstant(now, s.countingSince))));
  return sessionTotalSeconds(s) + running;
}

/**
 * Where the job `work.close_stale_counting_intervals` ends a silent counting interval: the last sign of presence
 * plus the grace, never later than now (§4.5 rule 2).
 */
export function staleIntervalEnd(s: Pick<SessionState, 'countingSince' | 'lastHeartbeatAt'>, graceSeconds: number, now: Instant): Instant | null {
  if (s.countingSince === null) return null;
  const lastSeen = s.lastHeartbeatAt === null ? s.countingSince : maxInstant(s.lastHeartbeatAt, s.countingSince);
  const end = addSeconds(lastSeen, graceSeconds);
  return compareInstants(end, now) < 0 ? end : null;
}

/**
 * Outage credit for one gap (§4.13, D-35): its overlap with the incident window, less what was already added or
 * credited for it, capped at `work.outage_credit_max_minutes`. Never negative.
 */
export function outageCreditFor(gap: Gap, window: { from: Instant; to: Instant }, now: Instant, maxSeconds: number): number {
  const gapEnd = gap.to ?? now;
  const start = maxInstant(gap.from, window.from);
  const end = minInstant(gapEnd, window.to);
  if (compareInstants(end, start) <= 0) return 0;
  const overlap = Math.floor(secondsBetween(start, end));
  return Math.max(0, Math.min(maxSeconds, overlap - gap.filledSeconds));
}
