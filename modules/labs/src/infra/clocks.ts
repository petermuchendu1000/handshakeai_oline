/**
 * Platform clocks and calendars as 13 uses them (26 §3.8; 13 §7 "SLA clocks used"): StartClock / PauseClock /
 * ResumeClock / StopClock are kernel SQL functions callable only as the clock's owner writer (`writer_labs`).
 * A missing clock definition (26's catalogue seed) fails closed as a Result, never a half-applied command.
 */
import { ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { labsFail } from '../domain/errors';
import { iso, sqlOf } from './sql';

function clockFailure(error: unknown): Result<never> | null {
  const message = (error as { message?: string })?.message ?? '';
  if (/^PLATFORM\.(DEFINITION_MISSING|CALENDAR_INCOMPLETE|PARAMETER_MISSING|EXPLICIT_DUE_AT_NOT_ALLOWED)/.test(message)) {
    return labsFail('DEPENDENCY_UNAVAILABLE', { dependency: 'platform.sla_definitions', cause: message.slice(0, 200) });
  }
  if (/^PLATFORM\.CLOCK_ALREADY_OPEN/.test(message)) return labsFail('CONFLICT', { cause: 'clock_already_open' });
  if (/^(CONFLICT|NOT_FOUND): clock/.test(message)) return labsFail('CONFLICT', { cause: message.slice(0, 120) });
  return null;
}

async function inSavepoint<T>(tx: DbTransaction, fn: (sql: ReturnType<typeof sqlOf>) => Promise<T>): Promise<Result<T>> {
  try {
    return ok((await sqlOf(tx).savepoint(async (sp) => fn(sp as never))) as T);
  } catch (error) {
    const f = clockFailure(error);
    if (f) return f;
    throw error;
  }
}

export interface StartClockInput {
  readonly clockCode: 'SLA-LEAD-REPLY' | 'SLA-SOW-DRAFT' | 'SLA-RULE-GRACE';
  readonly subjectType: string;
  readonly subjectId: string;
  readonly targetValue: number;
  readonly parameterVersionRef: string;
  readonly labOrgId: string | null;
  readonly dueAt?: Instant | null;
  readonly startDecisionRecordId?: string | null;
  readonly actorKind: string;
  readonly actorId: string | null;
  readonly correlationId: string;
}

/** As writer_labs. Returns the clock id (writer roles cannot read clocks back; use `previewDueAt` for the date). */
export async function startClock(writer: DbTransaction, c: StartClockInput): Promise<Result<{ clockId: string }>> {
  return inSavepoint(writer, async (sql) => {
    const rows = await sql<{ id: string }[]>`
      select platform.start_clock(
        p_clock_code => ${c.clockCode}, p_subject_type => ${c.subjectType}, p_subject_id => ${c.subjectId},
        p_target_value => ${c.targetValue}, p_parameter_version_ref => ${c.parameterVersionRef}, p_lab_org_id => ${c.labOrgId},
        p_due_at => ${c.dueAt ?? null}, p_start_decision_record_id => ${c.startDecisionRecordId ?? null},
        p_actor_kind => ${c.actorKind}, p_actor_id => ${c.actorId}, p_correlation_id => ${c.correlationId}) as id`;
    return { clockId: (rows[0] as { id: string }).id };
  });
}

export async function stopClock(writer: DbTransaction, clockId: string, reason: string, actor: { kind: string; id: string | null; correlationId: string }): Promise<Result<string | null>> {
  return inSavepoint(writer, async (sql) => {
    const rows = await sql<{ outcome: string }[]>`
      select platform.stop_clock(${clockId}, ${reason}, ${actor.kind}, ${actor.id}, ${actor.correlationId}) as outcome`;
    return rows[0]?.outcome ?? null;
  });
}

export async function pauseClock(writer: DbTransaction, clockId: string, reasonCode: string, decisionRecordId: string, actor: { kind: string; id: string | null; correlationId: string }): Promise<Result<void>> {
  return inSavepoint(writer, async (sql) => {
    await sql`select platform.pause_clock(${clockId}, ${reasonCode}, ${decisionRecordId}, ${actor.kind}, ${actor.id}, ${actor.correlationId})`;
  });
}

export async function resumeClock(writer: DbTransaction, clockId: string, decisionRecordId: string | null, actor: { kind: string; id: string | null; correlationId: string }): Promise<Result<void>> {
  if (decisionRecordId === null) return labsFail('CONFLICT', { cause: 'resume_needs_decision' });
  return inSavepoint(writer, async (sql) => {
    await sql`select platform.resume_clock(${clockId}, ${decisionRecordId}, ${actor.kind}, ${actor.id}, ${actor.correlationId})`;
  });
}

/** Clock state as the request may see it (RLS on platform.sla_clocks). */
export async function clockState(tx: DbTransaction, clockId: string): Promise<{ status: string; dueAt: Instant | null } | null> {
  const rows = await sqlOf(tx)<{ status: string; due_at: Date | null }[]>`select status, due_at from platform.sla_clocks where id = ${clockId}`;
  const r = rows[0];
  return r ? { status: r.status, dueAt: iso(r.due_at) } : null;
}

/** The contracting entity's business calendar (UK Ltd → England and Wales, ADR-0015); readable by request roles. */
export async function contractingCalendarId(tx: DbTransaction): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select id from platform.business_calendars where code = 'GB-ENG' and status = 'active'`;
  return rows[0]?.id ?? null;
}

/** `platform.add_business_time` (26 §3.8): business days on the calendar. */
export async function addBusinessDays(tx: DbTransaction, calendarId: string, from: Instant, days: number): Promise<Instant> {
  const rows = await sqlOf(tx)<{ at: Date }[]>`select platform.add_business_time(${calendarId}, ${from}, ${days}, 'business_days') as at`;
  return iso((rows[0] as { at: Date }).at) as Instant;
}

/** `platform.preview_due_at` (granted to request roles): the due date a clock started now would get. */
export async function previewDueAt(tx: DbTransaction, clockCode: string, at: Instant, targetValue: number): Promise<Result<Instant>> {
  return inSavepoint(tx, async (sql) => {
    const rows = await sql<{ due: Date }[]>`select platform.preview_due_at(${clockCode}, ${at}, ${targetValue}, null) as due`;
    return iso((rows[0] as { due: Date }).due) as Instant;
  });
}

/** The DR of a clock's latest pause (request roles read clock events under the clock's policies). */
export async function lastPauseDecision(tx: DbTransaction, clockId: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string | null }[]>`
    select decision_record_id as id from platform.sla_clock_events where clock_id = ${clockId} and event_type = 'paused' order by recorded_at desc limit 1`;
  return rows[0]?.id ?? null;
}
