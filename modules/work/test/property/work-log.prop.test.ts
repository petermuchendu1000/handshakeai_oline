import { addSeconds, instant, secondsBetween, type Instant } from '@pantheons/kernel';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { canonicalJson } from '../../src/domain/jcs';
import { applyEvent, findGap, foldEvents, unfilledGapSeconds, type IncomingEvent, type RecordedEvent, type SessionState } from '../../src/domain/work-log';
import { classifyCorrection } from '../../src/domain/time-corrections';

const T0 = instant('2026-10-09T10:00:00.000Z');
const P = { heartbeatTimeoutSeconds: 150, skewToleranceSeconds: 5 };
const TAB = 'tab';
const fresh: SessionState = {
  status: 'open',
  meterState: 'running',
  leadTabId: TAB,
  countingSince: null,
  countingSinceMonoMs: null,
  lastHeartbeatAt: null,
  uncountedSince: null,
  loggedSeconds: 0,
  pausedSeconds: 0,
  heldSeconds: 0,
  addedSeconds: 0,
  outageCreditSeconds: 0,
};

const step = fc.record({
  gap: fc.integer({ min: 0, max: 3600 }),
  kind: fc.constantFrom('focus_lost', 'focus_gained', 'paused', 'resumed', 'held_idle', 'time_added', 'heartbeat'),
  // The device's monotonic clock may run fast, slow or jump (tampered or wrong).
  monoSkew: fc.integer({ min: -600_000, max: 36_000_000 }),
  late: fc.boolean(),
  add: fc.integer({ min: 1, max: 7200 }),
});

function run(steps: { gap: number; kind: string; monoSkew: number; late: boolean; add: number }[]) {
  const s = applyEvent(fresh, { type: 'opened', cause: null, source: 'client', tabId: TAB, clientMonoMs: 0 }, T0, P);
  if (!s.ok) throw new Error('open');
  let session = s.session;
  let now: Instant = T0;
  let mono = 0;
  const events: RecordedEvent[] = [{ type: 'opened', cause: null, occurredAt: T0, seconds: null, refersToGapFrom: null }];
  const history: SessionState[] = [session];
  for (const st of steps) {
    now = addSeconds(now, st.gap);
    mono += st.gap * 1000 + st.monoSkew;
    if (st.kind === 'heartbeat') {
      if (session.countingSince !== null) session = { ...session, lastHeartbeatAt: now };
      continue;
    }
    const cause = st.kind === 'focus_lost' ? (st.late ? 'offline' : 'tab_hidden') : st.kind === 'paused' || st.kind === 'resumed' ? 'manual' : st.kind === 'held_idle' ? 'idle' : st.kind === 'time_added' ? 'hold_gap' : null;
    const gap = st.kind === 'time_added' ? (foldEvents(events).gaps.at(-1) ?? null) : null;
    const e: IncomingEvent = {
      type: st.kind as IncomingEvent['type'],
      cause: cause as IncomingEvent['cause'],
      source: 'client',
      tabId: TAB,
      clientMonoMs: Math.max(0, mono),
      deliveredLate: st.late,
      ...(st.kind === 'time_added' ? { seconds: st.add, refersToGapFrom: gap?.from ?? null } : {}),
    };
    const r = applyEvent(session, e, now, P, gap ? findGap(events, gap.from) : null);
    if (!r.ok) continue;
    session = r.session;
    history.push(session);
    events.push({ type: e.type, cause: e.cause, occurredAt: r.occurredAt, seconds: e.seconds ?? null, refersToGapFrom: e.refersToGapFrom ?? null });
  }
  return { session, events, history, now };
}

describe('Work log properties', () => {
  test('work.i7_client_clock_cannot_inflate: counted time never exceeds the server-observed span plus tolerance per interval', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const { session, now, events } = run(steps);
        const intervals = events.filter((e) => ['focus_lost', 'paused', 'held_idle'].includes(e.type)).length + 1;
        expect(session.loggedSeconds).toBeLessThanOrEqual(secondsBetween(T0, now) + intervals * P.skewToleranceSeconds);
      }),
    );
  });

  test('work.c5_no_time_decrement_path: no event ever lowers counted, added, held or paused time', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const { history } = run(steps);
        for (let i = 1; i < history.length; i += 1) {
          const a = history[i - 1] as SessionState;
          const b = history[i] as SessionState;
          expect(b.loggedSeconds).toBeGreaterThanOrEqual(a.loggedSeconds);
          expect(b.addedSeconds).toBeGreaterThanOrEqual(a.addedSeconds);
          expect(b.heldSeconds).toBeGreaterThanOrEqual(a.heldSeconds);
          expect(b.pausedSeconds).toBeGreaterThanOrEqual(a.pausedSeconds);
        }
      }),
    );
  });

  test('work.i6_totals_match_events: the projection equals the fold of the recorded events', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const { session, events } = run(steps);
        const f = foldEvents(events);
        expect(f.loggedSeconds).toBe(session.loggedSeconds);
        expect(f.addedSeconds).toBe(session.addedSeconds);
      }),
    );
  });

  test('work.i18_time_added_bounded_by_gap: added time per gap never exceeds the gap', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const { events, now } = run(steps);
        for (const g of foldEvents(events).gaps) {
          // The skew tolerance may end an interval a few seconds past the next start: such a gap is empty, never negative.
          const span = Math.max(0, Math.floor(secondsBetween(g.from, g.to ?? now)));
          expect(g.filledSeconds).toBeLessThanOrEqual(span);
          expect(unfilledGapSeconds(g, now)).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });

  test('time corrections: a downward correction is always auto-accepted (C5: only the practitioner lowers their time)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000 }), fc.integer({ min: 1, max: 100_000 }), fc.integer({ min: 0, max: 20_000 }), (logged, requested, bps) => {
        if (requested <= logged) expect(classifyCorrection(logged, requested, bps)).toBe('auto_accepted');
      }),
    );
  });

  test('JCS is independent of key order', () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string({ maxLength: 8 }), fc.oneof(fc.integer(), fc.string(), fc.boolean(), fc.constant(null))), (obj) => {
        const reversed = Object.fromEntries(Object.entries(obj).reverse());
        expect(canonicalJson(reversed)).toBe(canonicalJson(obj));
      }),
    );
  });
});
