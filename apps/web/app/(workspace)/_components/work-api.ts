'use client';
/**
 * Browser-side calls to the workspace API routes (15 §4.2). JSON in, JSON out; a non-2xx carries an error body.
 *
 * Every response is PARSED, never cast. `call` used to end `return { ok: true, value: json as T }`, which made the
 * declared return type a claim rather than a check: TypeScript is obliged to believe an assertion, so the client
 * and the command could disagree indefinitely. They did — `openBrief` was declared as returning `meterState` and
 * `totalSeconds`, `work.OpenBrief` returns `{ briefId, sessionId, seq, reopened }`, and the client read two fields
 * that were never in the body. One went to `formatDuration`, which correctly refused it and took the whole brief
 * page down; the other left the meter `undefined`, and because the tick is gated on it the work log would have sat
 * at zero and never moved — on the surface that decides what someone is paid for, and without announcing itself.
 *
 * So each helper carries a schema and the TYPE IS DERIVED FROM IT (`z.output`), which makes the two impossible to
 * drift apart: there is one description of the shape, and it is the one that runs. A body that does not match is a
 * `WORK.RESPONSE_INVALID` result the caller already knows how to render, carrying the route and the offending
 * field paths in `details`, so the next mismatch is loud at the boundary instead of silent until something
 * downstream chokes on an `undefined` it was promised would never arrive.
 *
 * The schemas are declared here rather than imported from the commands because `modules/work` is server code — it
 * reaches the database and imports `server-only` — and `packages/contracts/src/work` carries command names, not
 * route output shapes. A shared client-safe schema for these six routes would be better than a careful copy, and
 * is worth adding when 15 next touches them. [reported]
 */
import { z } from 'zod';

export interface ApiError {
  readonly code: string;
  readonly message_key: string;
  readonly details?: Record<string, unknown>;
  readonly ref: string;
}
export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; error: ApiError };

const meterSchema = z.object({
  sessionId: z.string(),
  meterState: z.string(),
  loggedSeconds: z.number(),
  totalSeconds: z.number(),
  countingSince: z.string().nullable(),
  uncountedSince: z.string().nullable(),
});
export type Meter = z.output<typeof meterSchema>;

const leaseSchema = z.object({
  lease: z.literal('granted'),
  draftRev: z.number(),
  answersRevs: z.record(z.string(), z.number()),
  sessionId: z.string().nullable(),
});
/** `work.OpenBrief`'s real output. It is NOT a meter: that comes from `heartbeat` and `sendEvents`. */
const openBriefSchema = z.object({ briefId: z.string(), sessionId: z.string(), seq: z.number(), reopened: z.boolean() });
const saveAnswerSchema = z.object({ status: z.string(), rev: z.number(), draftRev: z.number(), savedAt: z.string() });
const sendEventsSchema = meterSchema.extend({ results: z.array(z.unknown()) });
const heartbeatSchema = meterSchema.extend({ reservedUntil: z.string().nullable() });

async function call<S extends z.ZodType>(schema: S, path: string, method: string, body: unknown): Promise<ApiResult<z.output<S>>> {
  try {
    const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json: unknown = await res.json().catch(() => ({}));
    if (res.ok) {
      const parsed = schema.safeParse(json);
      if (parsed.success) return { ok: true, value: parsed.data };
      // A 2xx whose body is not the shape this client was built against: the server changed, or this file is stale.
      // Refusing here keeps the mismatch at the boundary that can name it, instead of letting `undefined` travel.
      const fields = parsed.error.issues.map((i) => i.path.join('.') || '(root)').join(', ');
      return { ok: false, status: res.status, error: { code: 'WORK.RESPONSE_INVALID', message_key: 'errors.unknown', ref: 'ERR-000000', details: { path, method, fields } } };
    }
    const error = (json as { error?: ApiError }).error ?? { code: 'WORK.UNKNOWN', message_key: 'errors.unknown', ref: 'ERR-000000' };
    return { ok: false, status: res.status, error };
  } catch {
    return { ok: false, status: 0, error: { code: 'WORK.OFFLINE', message_key: 'errors.offline', ref: 'ERR-000000' } };
  }
}

export const claimLease = (briefId: string, tabId: string, force = false) =>
  call(leaseSchema, `/api/work/briefs/${briefId}/lease`, 'POST', { tab_id: tabId, force });

export const openBrief = (briefId: string, tabId: string, clientMonoMs: number, clientEventId: string) =>
  call(openBriefSchema, `/api/work/briefs/${briefId}/open`, 'POST', { tab_id: tabId, client_mono_ms: clientMonoMs, client_event_id: clientEventId });

export const saveAnswer = (briefId: string, body: Record<string, unknown>) =>
  call(saveAnswerSchema, `/api/work/briefs/${briefId}/draft`, 'PATCH', body);

export const sendEvents = (sessionId: string, tabId: string, events: Record<string, unknown>[]) =>
  call(sendEventsSchema, `/api/work/sessions/${sessionId}/events`, 'POST', { tab_id: tabId, events });

export const heartbeat = (sessionId: string, tabId: string, clientMonoMs: number) =>
  call(heartbeatSchema, `/api/work/sessions/${sessionId}/heartbeat`, 'POST', { tab_id: tabId, client_mono_ms: clientMonoMs, visible: true });
