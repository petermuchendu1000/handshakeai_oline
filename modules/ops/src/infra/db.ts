/**
 * Row helpers and guarded SQL for ops infra. postgres.js returns snake_case keys, `Date` for timestamps and `bigint`
 * for int8; `camel` converts keys and turns timestamps into canonical instants (civil dates are selected `::text`).
 * `guarded` runs a statement group in a SAVEPOINT and turns the database guards' `OPS.*` / `STANDING.*` /
 * `PLATFORM.*` exceptions into error Results, so a refused write is an expected outcome, not a bug (37 §2).
 */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, instantFromEpochMs, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { opsErrorFromDatabase } from '../domain/errors';

export const sql = sqlOf;

type CamelCase<S extends string> = S extends `${infer H}_${infer T}` ? `${H}${Capitalize<CamelCase<T>>}` : S;
export type Camel<T> = { [K in keyof T as K extends string ? CamelCase<K> : K]: T[K] extends Date ? Instant : T[K] extends Date | null ? Instant | null : T[K] };

export function camel<T extends Record<string, unknown>>(row: T): Camel<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = v instanceof Date ? instantFromEpochMs(v.getTime()) : v;
  return out as Camel<T>;
}

export function at(d: Date | null | undefined): Instant | null {
  return d === null || d === undefined ? null : instantFromEpochMs(d.getTime());
}

export function atReq(d: Date): Instant {
  return instantFromEpochMs(d.getTime());
}

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
}

const GUARD_SQLSTATES = new Set(['P0001', '42501', '23505', '22023', '23514', 'P0002', '40001']);

/** Runs `fn` in a savepoint; database guard failures become error Results (the caller's command then rolls back). */
export async function guarded<T>(tx: DbTransaction, fn: (s: TransactionSql) => Promise<T>): Promise<Result<T>> {
  try {
    const value = (await sqlOf(tx).savepoint(async (sp) => fn(sp))) as T;
    return { ok: true, value };
  } catch (error) {
    const e = error as PgErrorLike;
    if (e?.code !== undefined && GUARD_SQLSTATES.has(e.code) && typeof e.message === 'string') {
      const parsed = opsErrorFromDatabase(e.message);
      if (parsed) return fail({ code: parsed.code, category: parsed.category, ...(parsed.detail ? { details: { detail: parsed.detail } } : {}) });
      if (e.code === '23505') return fail({ code: 'OPS.CONFLICT', category: 'conflict', details: { detail: e.message } });
      if (e.code === '40001' || e.message.startsWith('CONFLICT')) return fail({ code: 'OPS.CONFLICT', category: 'conflict' });
      if (e.code === 'P0002') return fail({ code: 'OPS.NOT_FOUND', category: 'not_found' });
      if (e.code === '23514') return fail({ code: 'OPS.VALIDATION', category: 'validation', details: { detail: e.message } });
    }
    throw error;
  }
}

/** SHA-256 (lowercase hex) of a text, computed by the database (the same function the case_texts check uses). */
export async function sha256Of(tx: DbTransaction, text: string): Promise<string> {
  const rows = await sqlOf(tx)<{ h: string }[]>`select encode(sha256(convert_to(${text}, 'UTF8')), 'hex') as h`;
  return rows[0]?.h as string;
}

/** Stores erasable companion text (00 §8.4) and returns its hash; idempotent. Runs as writer_ops. */
export async function putText(writer: DbTransaction, body: string): Promise<string> {
  const rows = await sqlOf(writer)<{ h: string }[]>`
    with h as (select encode(sha256(convert_to(${body}, 'UTF8')), 'hex') as h)
    insert into ops.case_texts (sha256, body) select h.h, ${body} from h on conflict (sha256) do nothing
    returning sha256 as h`;
  return rows[0]?.h ?? (await sha256Of(writer, body));
}

export async function textOf(tx: DbTransaction, hash: string | null): Promise<string | null> {
  if (hash === null) return null;
  const rows = await sqlOf(tx)<{ body: string }[]>`select body from ops.case_texts where sha256 = ${hash}`;
  return rows[0]?.body ?? null;
}

/** `app.staff_can(permission, lab_org_id, field_id)` (00 §5.3): grant, scopes and aal2. */
export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null, fieldId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}::uuid, ${fieldId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

/** The practitioner's user id and time zone (app.practitioner_user_facts). */
export async function practitionerFacts(tx: DbTransaction, practitionerId: string): Promise<{ userId: string | null; timeZone: string }> {
  const rows = await sqlOf(tx)<{ user_id: string | null; time_zone: string | null }[]>`select user_id, time_zone from app.practitioner_user_facts(${practitionerId}::uuid)`;
  return { userId: rows[0]?.user_id ?? null, timeZone: rows[0]?.time_zone ?? 'UTC' };
}

/** A commitment parameter at an instant (ops.get_commitment_parameter); null when no approved value is effective. */
export async function commitmentParameter<T = unknown>(tx: DbTransaction, key: string, atInstant: string): Promise<{ id: string; value: T; versionNo: number } | null> {
  const r = await guarded(tx, (s) => s<{ parameter_id: string; value: T; version_no: number }[]>`select parameter_id, value, version_no from ops.get_commitment_parameter(${key}, ${atInstant}::timestamptz)`);
  if (!r.ok) return null;
  const row = r.value[0];
  return row ? { id: row.parameter_id, value: row.value, versionNo: row.version_no } : null;
}

/** An operational parameter (`ops.*`, platform.config_parameters) at an instant; null when unset. */
export async function configParameter<T = unknown>(tx: DbTransaction, key: string, atInstant: string): Promise<T | null> {
  const r = await guarded(tx, (s) => s<{ value: T }[]>`select value from platform.get_parameter(${key}, ${atInstant}::timestamptz)`);
  return r.ok ? (r.value[0]?.value ?? null) : null;
}

export async function numberConfig(tx: DbTransaction, key: string, atInstant: string, fallback: number | null = null): Promise<number | null> {
  const v = await configParameter<unknown>(tx, key, atInstant);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
