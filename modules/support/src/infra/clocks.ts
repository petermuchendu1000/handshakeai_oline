/**
 * 26's clock kernel through its SQL functions (24 §3.4): support starts and stops clocks as writer_support and never
 * edits them. Targets come from parameters; the version used is recorded on the clock.
 */
import { sqlOf } from '@pantheons/db';
import type { ActorContext, DbTransaction, Result } from '@pantheons/kernel';
import { guarded, iso } from './db';

export interface StartClock {
  readonly clockCode: string;
  readonly subjectType: 'ticket' | 'privacy_request';
  readonly subjectId: string;
  readonly targetValue: number;
  readonly parameterVersionRef: string;
  readonly labOrgId: string | null;
  readonly practitionerId: string | null;
  /** Explicit due (re-route from the round's original start, received-time start, statutory month rule). */
  readonly dueAt?: string | null;
  readonly actor: ActorContext;
}

function actorKind(actor: ActorContext): string {
  return actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff' || actor.kind === 'system' || actor.kind === 'anonymous' ? actor.kind : 'system';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function corr(actor: ActorContext): string | null {
  return UUID.test(actor.correlationId) ? actor.correlationId : null;
}

export async function startClock(w: DbTransaction, c: StartClock): Promise<Result<{ clockId: string; dueAt: string }>> {
  const r = await guarded(w, (s) => s<{ id: string }[]>`
    select platform.start_clock(p_clock_code => ${c.clockCode}, p_subject_type => ${c.subjectType}, p_subject_id => ${c.subjectId}::uuid,
      p_target_value => ${c.targetValue}, p_parameter_version_ref => ${c.parameterVersionRef}, p_lab_org_id => ${c.labOrgId}::uuid,
      p_subject_practitioner_id => ${c.practitionerId}::uuid, p_due_at => ${c.dueAt ?? null}::timestamptz,
      p_actor_kind => ${actorKind(c.actor)}, p_actor_id => ${c.actor.userId}::uuid, p_correlation_id => ${corr(c.actor)}::uuid) as id`);
  if (!r.ok) return r;
  const clockId = r.value[0]?.id as string;
  const due = await sqlOf(w)<{ dueAt: Date }[]>`select due_at as "dueAt" from platform.sla_clocks where id = ${clockId}`;
  return { ok: true, value: { clockId, dueAt: iso(due[0]?.dueAt) ?? new Date().toISOString() } };
}

/** StopClock; a stopped or missing clock is left alone (idempotent stops). */
export async function stopClock(w: DbTransaction, clockId: string | null, reason: string, actor: ActorContext): Promise<Result<'met' | 'missed' | 'none'>> {
  if (clockId === null) return { ok: true, value: 'none' };
  const st = await sqlOf(w)<{ status: string }[]>`select status from platform.sla_clocks where id = ${clockId}`;
  if (!st[0] || st[0].status === 'stopped') return { ok: true, value: 'none' };
  const r = await guarded(w, (s) => s<{ outcome: 'met' | 'missed' }[]>`select platform.stop_clock(${clockId}::uuid, ${reason}, ${actorKind(actor)}, ${actor.userId}::uuid, ${corr(actor)}::uuid) as outcome`);
  return r.ok ? { ok: true, value: r.value[0]?.outcome ?? 'met' } : r;
}

/**
 * `decisionRecordId` is cast to `uuid` here, so the caller passes the database form: `toUuid(dr.value.decisionRecordId)`,
 * never the typed id. A typed id reaches this as a cast failure, not a type error (18's commands show the pattern).
 */
export async function extendClock(w: DbTransaction, clockId: string, newDueAt: string, reasonCode: string, decisionRecordId: string, actor: ActorContext): Promise<Result<void>> {
  const r = await guarded(w, (s) => s`select platform.extend_clock(${clockId}::uuid, ${newDueAt}::timestamptz, ${reasonCode}, ${decisionRecordId}::uuid, ${actorKind(actor)}, ${actor.userId}::uuid, ${corr(actor)}::uuid)`);
  return r.ok ? { ok: true, value: undefined } : r;
}

export interface ClockRow {
  readonly id: string;
  readonly clockCode: string;
  readonly status: string;
  readonly startedAt: string;
  readonly dueAt: string;
  readonly breachedAt: string | null;
  readonly outcome: string | null;
}

export async function clockById(tx: DbTransaction, id: string | null): Promise<ClockRow | null> {
  if (id === null) return null;
  const rows = await sqlOf(tx)<{ id: string; clockCode: string; status: string; startedAt: Date; dueAt: Date; breachedAt: Date | null; outcome: string | null }[]>`
    select id, clock_code as "clockCode", status, started_at as "startedAt", due_at as "dueAt", breached_at as "breachedAt", outcome
      from platform.sla_clocks where id = ${id}`;
  const c = rows[0];
  return c ? { id: c.id, clockCode: c.clockCode, status: c.status, startedAt: iso(c.startedAt) as string, dueAt: iso(c.dueAt) as string, breachedAt: iso(c.breachedAt), outcome: c.outcome } : null;
}

/** platform.PreviewDueAt (26, 35 R-137): the due a clock started at `at` would get. Null when undefined. */
export async function previewDueAt(tx: DbTransaction, clockCode: string, at: string, targetValue: number): Promise<string | null> {
  try {
    const rows = await sqlOf(tx).savepoint((s) => s<{ due: Date }[]>`select platform.preview_due_at(${clockCode}, ${at}::timestamptz, ${targetValue}) as due`);
    return iso((rows as unknown as { due: Date }[])[0]?.due);
  } catch {
    return null;
  }
}

/** The due of the round's original start under a (new) clock code (I-6: re-routing cannot buy time). */
export async function dueFromStart(tx: DbTransaction, clockCode: string, startedAt: string, targetValue: number): Promise<string | null> {
  return previewDueAt(tx, clockCode, startedAt, targetValue);
}
