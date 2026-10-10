'use client';
/** Browser-side calls to the workspace API routes (15 §4.2). JSON in, JSON out; a non-2xx carries an error body. */

export interface ApiError {
  readonly code: string;
  readonly message_key: string;
  readonly details?: Record<string, unknown>;
  readonly ref: string;
}
export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; error: ApiError };

async function call<T>(path: string, method: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json: unknown = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, value: json as T };
    const error = (json as { error?: ApiError }).error ?? { code: 'WORK.UNKNOWN', message_key: 'errors.unknown', ref: 'ERR-000000' };
    return { ok: false, status: res.status, error };
  } catch {
    return { ok: false, status: 0, error: { code: 'WORK.OFFLINE', message_key: 'errors.offline', ref: 'ERR-000000' } };
  }
}

export const claimLease = (briefId: string, tabId: string, force = false) =>
  call<{ lease: 'granted'; draftRev: number; answersRevs: Record<string, number>; sessionId: string | null }>(`/api/work/briefs/${briefId}/lease`, 'POST', { tab_id: tabId, force });

/**
 * `work.OpenBrief` returns the session it opened, NOT a meter: its output is `{ briefId, sessionId, seq, reopened }`
 * (`modules/work/src/commands/open-brief.ts`). This was declared here as if it returned `meterState` and
 * `totalSeconds`, and because `call` casts the JSON rather than parsing it, nothing caught the mismatch: the
 * workspace read two fields that were never in the body, set the meter to `undefined`, and `formatDuration` threw
 * `RangeError: Duration must be a non-negative number of seconds`, taking the whole brief page down. The meter
 * comes from `heartbeat` and `sendEvents`, which really do return one.
 */
export const openBrief = (briefId: string, tabId: string, clientMonoMs: number, clientEventId: string) =>
  call<{ briefId: string; sessionId: string; seq: number; reopened: boolean }>(`/api/work/briefs/${briefId}/open`, 'POST', { tab_id: tabId, client_mono_ms: clientMonoMs, client_event_id: clientEventId });

export const saveAnswer = (briefId: string, body: Record<string, unknown>) =>
  call<{ status: string; rev: number; draftRev: number; savedAt: string }>(`/api/work/briefs/${briefId}/draft`, 'PATCH', body);

export interface Meter {
  sessionId: string;
  meterState: string;
  loggedSeconds: number;
  totalSeconds: number;
  countingSince: string | null;
  uncountedSince: string | null;
}
export const sendEvents = (sessionId: string, tabId: string, events: Record<string, unknown>[]) =>
  call<Meter & { results: unknown[] }>(`/api/work/sessions/${sessionId}/events`, 'POST', { tab_id: tabId, events });

export const heartbeat = (sessionId: string, tabId: string, clientMonoMs: number) =>
  call<Meter & { reservedUntil: string | null }>(`/api/work/sessions/${sessionId}/heartbeat`, 'POST', { tab_id: tabId, client_mono_ms: clientMonoMs, visible: true });
