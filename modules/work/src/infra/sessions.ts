/**
 * SQL for Work log sessions and events (15 §2.2, §4.5). Events are appended only through
 * `work.append_work_log_event` (idempotent per (session, client_event_id); the sequence trigger serialises per
 * session and lets only the lease tab start counting). Session totals are written by the command from the pure
 * `applyEvent`, and `work.work_sessions__time_never_decreases` refuses any decrease (C5).
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { RecordedEvent, SessionState, WorkLogCause, WorkLogEventType } from '../domain/work-log';
import { atReq, SESSION_COLUMNS, toSession, type RawRow, type SessionRow } from './rows';

export async function findSession(tx: DbTransaction, sessionId: string, lock = false): Promise<SessionRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s where s.id = ${sessionId} for update`
    : await sql<RawRow[]>`select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s where s.id = ${sessionId}`;
  return rows[0] ? toSession(rows[0]) : null;
}

export async function openSessionOf(tx: DbTransaction, subjectType: SessionRow['subjectType'], subjectId: string, lock = false): Promise<SessionRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s where s.subject_type = ${subjectType} and s.subject_id = ${subjectId} and s.status = 'open' for update`
    : await sql<RawRow[]>`select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s where s.subject_type = ${subjectType} and s.subject_id = ${subjectId} and s.status = 'open'`;
  return rows[0] ? toSession(rows[0]) : null;
}

export async function latestSessionOf(tx: DbTransaction, subjectType: SessionRow['subjectType'], subjectId: string): Promise<SessionRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s where s.subject_type = ${subjectType} and s.subject_id = ${subjectId} order by s.seq desc limit 1`;
  return rows[0] ? toSession(rows[0]) : null;
}

export async function sessionsOfSubject(tx: DbTransaction, subjectType: SessionRow['subjectType'], subjectId: string): Promise<SessionRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s where s.subject_type = ${subjectType} and s.subject_id = ${subjectId} order by s.seq`;
  return rows.map(toSession);
}

/** The practitioner's counting session other than `except` (I5: at most one counts at any instant). */
export async function otherCountingSession(w: DbTransaction, practitionerId: string, except: string): Promise<SessionRow | null> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s
     where s.practitioner_id = ${practitionerId} and s.counting_since is not null and s.id <> ${except} for update`;
  return rows[0] ? toSession(rows[0]) : null;
}

export interface NewSession {
  readonly labOrgId: string | null;
  readonly practitionerId: string;
  readonly subjectType: SessionRow['subjectType'];
  readonly subjectId: string;
  readonly reviewKind: SessionRow['reviewKind'];
  readonly seq: number;
  readonly briefId: string | null;
  readonly engagementId: string | null;
  readonly placementId: string | null;
  readonly protectedCategory: string | null;
  readonly capSeconds: number | null;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly leadTabId: string | null;
  readonly openedAt: Instant;
  readonly meterState: SessionRow['meterState'];
}

export async function insertSession(w: DbTransaction, s: NewSession): Promise<SessionRow> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    insert into work.work_sessions as s (lab_org_id, practitioner_id, subject_type, subject_id, review_kind, seq, brief_id, engagement_id,
      placement_id, protected_category, cap_seconds, estimate_min_seconds, estimate_max_seconds, lead_tab_id, opened_at, meter_state, status)
    values (${s.labOrgId}, ${s.practitionerId}, ${s.subjectType}, ${s.subjectId}, ${s.reviewKind}, ${s.seq}, ${s.briefId}, ${s.engagementId},
      ${s.placementId}, ${s.protectedCategory}, ${s.capSeconds}, ${s.estimateMinSeconds}, ${s.estimateMaxSeconds}, ${s.leadTabId},
      ${s.openedAt}, ${s.meterState}, 'open')
    returning ${sql.unsafe(SESSION_COLUMNS)}`;
  return toSession(rows[0] as RawRow);
}

/** Writes the mutable meter fields of a session (the ledger is the events; these are its projection). */
export async function saveSession(
  w: DbTransaction,
  id: string,
  s: SessionState & { closedAt?: Instant | null; closeReason?: string | null },
): Promise<void> {
  await sqlOf(w)`
    update work.work_sessions set status = ${s.status}, meter_state = ${s.meterState}, lead_tab_id = ${s.leadTabId},
           counting_since = ${s.countingSince}, counting_since_mono_ms = ${s.countingSinceMonoMs}, last_heartbeat_at = ${s.lastHeartbeatAt},
           uncounted_since = ${s.uncountedSince}, logged_seconds = ${s.loggedSeconds}, paused_seconds = ${s.pausedSeconds},
           held_seconds = ${s.heldSeconds}, added_seconds = ${s.addedSeconds}, outage_credit_seconds = ${s.outageCreditSeconds},
           closed_at = coalesce(${s.closedAt ?? null}::timestamptz, closed_at), close_reason = coalesce(${s.closeReason ?? null}, close_reason)
     where id = ${id}`;
}

export async function setLeadTab(w: DbTransaction, id: string, tabId: string | null): Promise<void> {
  await sqlOf(w)`update work.work_sessions set lead_tab_id = ${tabId} where id = ${id} and status = 'open'`;
}

export async function touchHeartbeat(w: DbTransaction, id: string, now: Instant): Promise<void> {
  await sqlOf(w)`update work.work_sessions set last_heartbeat_at = ${now} where id = ${id} and status = 'open'`;
}

export async function setCycleCutoff(w: DbTransaction, id: string, cutoff: Instant): Promise<void> {
  await sqlOf(w)`update work.work_sessions set pay_cycle_cutoff_at = ${cutoff} where id = ${id}`;
}

export interface EventToAppend {
  readonly sessionId: string;
  readonly type: WorkLogEventType;
  readonly cause: WorkLogCause | null;
  readonly source: 'client' | 'server' | 'system';
  readonly tabId: string | null;
  readonly occurredAt: Instant;
  readonly clientEventId: string | null;
  readonly clientOccurredAt: Instant | null;
  readonly clientMonoMs: number | null;
  readonly seconds?: number | null;
  readonly refersToGapFrom?: Instant | null;
  readonly noteSha256?: string | null;
  readonly incidentRef?: string | null;
  readonly decisionRecordId?: string | null;
}

/** Appends one event; returns its id. A replayed `client_event_id` returns the existing id (idempotent). */
export async function appendEvent(w: DbTransaction, e: EventToAppend): Promise<string> {
  const sql = sqlOf(w);
  const payload = {
    session_id: e.sessionId,
    type: e.type,
    cause: e.cause,
    source: e.source,
    tab_id: e.tabId,
    occurred_at: e.occurredAt,
    client_event_id: e.clientEventId,
    client_occurred_at: e.clientOccurredAt,
    client_mono_ms: e.clientMonoMs,
    seconds: e.seconds ?? null,
    refers_to_gap_from: e.refersToGapFrom ?? null,
    note_sha256: e.noteSha256 ?? null,
    incident_ref: e.incidentRef ?? null,
    decision_record_id: e.decisionRecordId ?? null,
  };
  const rows = await sql<{ id: string }[]>`select work.append_work_log_event(${sql.json(payload as never)}) as id`;
  return rows[0]?.id as string;
}

export async function eventExists(tx: DbTransaction, sessionId: string, clientEventId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from work.work_log_events where session_id = ${sessionId} and client_event_id = ${clientEventId}`;
  return rows.length > 0;
}

export async function sessionEvents(tx: DbTransaction, sessionId: string): Promise<RecordedEvent[]> {
  const rows = await sqlOf(tx)<{ type: WorkLogEventType; cause: WorkLogCause | null; occurred_at: Date; seconds: number | null; refers_to_gap_from: Date | null }[]>`
    select type, cause, occurred_at, seconds, refers_to_gap_from from work.work_log_events where session_id = ${sessionId} order by seq`;
  return rows.map((r) => ({
    type: r.type,
    cause: r.cause,
    occurredAt: atReq(r.occurred_at),
    seconds: r.seconds === null ? null : Number(r.seconds),
    refersToGapFrom: r.refers_to_gap_from === null ? null : atReq(r.refers_to_gap_from),
  }));
}

/** Pauses per session for E-31 ("Pauses: count, total"). */
export async function pauseCounts(tx: DbTransaction, sessionIds: readonly string[]): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return new Map();
  const rows = await sqlOf(tx)<{ session_id: string; n: number }[]>`
    select session_id, count(*)::int as n from work.work_log_events where session_id = any(${sessionIds as string[]}) and type = 'paused' group by session_id`;
  return new Map(rows.map((r) => [r.session_id, Number(r.n)]));
}

/** Silent counting sessions (job `work.close_stale_counting_intervals`). */
export async function countingSessionsSeenBefore(tx: DbTransaction, before: Instant, limit: number): Promise<SessionRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s
     where s.counting_since is not null and coalesce(s.last_heartbeat_at, s.counting_since) < ${before}
     order by coalesce(s.last_heartbeat_at, s.counting_since) limit ${limit}`;
  return rows.map(toSession);
}

/** Stores an optional "Add time" or skip note in the erasable companion (salted hash, 00 §8.4). */
export async function insertNote(w: DbTransaction, practitionerId: string, note: string, salt: Uint8Array, sha256: string): Promise<string> {
  await sqlOf(w)`
    insert into work.work_log_notes (note_sha256, salt, practitioner_id, note) values (${sha256}, ${Buffer.from(salt)}, ${practitionerId}, ${note})
    on conflict (note_sha256) do nothing`;
  return sha256;
}
