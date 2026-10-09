/**
 * The A-01 queue projection (25 §2.2.29, §3.12, §4.11): one row per open promise clock, fed only by 26's own
 * `platform.sla_clock.*` events and ordered by event id (UUIDv7, so string order is time order). Pure.
 */
export type QueueState = 'open' | 'at_risk' | 'breached' | 'done';
export type ClockEventKind = 'started' | 'at_risk' | 'breached' | 'paused' | 'resumed' | 'stopped';

export interface QueueRowState {
  readonly state: QueueState;
  readonly paused: boolean;
  readonly lastEventId: string;
}

export type QueueApply =
  | { readonly kind: 'ignore'; readonly why: 'stale' | 'no_row' | 'done' }
  | { readonly kind: 'insert'; readonly state: QueueState }
  | { readonly kind: 'update'; readonly state: QueueState; readonly paused: boolean; readonly breached: boolean };

/** §3.12: started → open; at_risk; breached; paused → open (paused); resumed keeps state; stopped → done. */
export function applyClockEvent(row: QueueRowState | null, kind: ClockEventKind, eventId: string): QueueApply {
  if (row === null) return kind === 'started' ? { kind: 'insert', state: 'open' } : kind === 'stopped' ? { kind: 'ignore', why: 'no_row' } : { kind: 'insert', state: kind === 'breached' ? 'breached' : kind === 'at_risk' ? 'at_risk' : 'open' };
  if (eventId <= row.lastEventId) return { kind: 'ignore', why: 'stale' };
  if (row.state === 'done') return { kind: 'ignore', why: 'done' };
  switch (kind) {
    case 'started':
      return { kind: 'update', state: row.state, paused: false, breached: false };
    case 'at_risk':
      return { kind: 'update', state: row.state === 'breached' ? 'breached' : 'at_risk', paused: row.paused, breached: false };
    case 'breached':
      return { kind: 'update', state: 'breached', paused: row.paused, breached: true };
    case 'paused':
      return { kind: 'update', state: row.state === 'breached' ? 'breached' : 'open', paused: true, breached: false };
    case 'resumed':
      return { kind: 'update', state: row.state, paused: false, breached: false };
    case 'stopped':
      return { kind: 'update', state: 'done', paused: false, breached: false };
  }
}

/** "Open next item": the oldest at-risk (then breached, then open) item by due time in the permitted queues. */
export function pickNext<T extends { state: QueueState; dueAt: string; excluded?: boolean }>(items: readonly T[]): T | null {
  const rank: Record<QueueState, number> = { breached: 0, at_risk: 1, open: 2, done: 9 };
  const candidates = items.filter((i) => i.state !== 'done' && !i.excluded);
  candidates.sort((a, b) => rank[a.state] - rank[b.state] || (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0));
  return candidates[0] ?? null;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] as number) : Math.round(((s[mid - 1] as number) + (s[mid] as number)) / 2);
}
