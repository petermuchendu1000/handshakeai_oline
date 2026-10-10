/**
 * Row helpers and guarded SQL for Platform's own infra (the same shape 25 Ops uses). postgres.js returns
 * snake_case keys, `Date` for timestamps and `bigint` for int8. `guarded` runs a statement group in a SAVEPOINT
 * and turns the kernel functions' `PLATFORM.*` exceptions into error Results, so a refused write is an expected
 * outcome and not a thrown bug (37 §2).
 */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, instantFromEpochMs, toUuid, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { platformErrorFromDatabase } from '../domain/errors';

export const sql = sqlOf;

/**
 * A domain id on its way into a `uuid` column or a `::uuid` cast (00 §3.2, §9.1).
 *
 * Typed ids (`dcr_01J…`) are the currency of the command layer — `ctx.recordDecision` returns one — while the
 * database stores uuids, so every `${id}::uuid` is a conversion point. Writing the typed id straight in fails
 * the cast with `22P02`, which aborts the whole transaction and reaches the caller as an opaque `25P02` with the
 * cause only in the Postgres log: a value the TypeScript types accept, rejected at run time.
 *
 * Applied at the SINK rather than at each call site on purpose. There are far more callers than columns, so the
 * next field added to the same insert cannot be the one that was missed — which is how `decision_record_id`
 * came to be cast raw in four separate places here.
 */
export function uuidOf(value: string | null | undefined): string | null {
  return value === null || value === undefined || value === '' ? null : toUuid(value);
}

export function at(d: Date | null | undefined): Instant | null {
  return d === null || d === undefined ? null : instantFromEpochMs(d.getTime());
}

export function atReq(d: Date): Instant {
  return instantFromEpochMs(d.getTime());
}

/** int8 comes back as a JS bigint; the contracts carry counts as decimal strings (00 §7.1). */
export function big(value: bigint | number | null | undefined): string {
  return value === null || value === undefined ? '0' : String(value);
}

export function num(value: bigint | number | null | undefined, fallback = 0): number {
  return value === null || value === undefined ? fallback : Number(value);
}

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
}

const GUARD_SQLSTATES = new Set(['P0001', '42501', '23505', '22023', '23514', 'P0002', '40001']);

export async function guarded<T>(tx: DbTransaction, fn: (s: TransactionSql) => Promise<T>): Promise<Result<T>> {
  try {
    const value = (await sqlOf(tx).savepoint(async (sp) => fn(sp))) as T;
    return { ok: true, value };
  } catch (error) {
    const e = error as PgErrorLike;
    if (e?.code !== undefined && GUARD_SQLSTATES.has(e.code) && typeof e.message === 'string') {
      const parsed = platformErrorFromDatabase(e.message);
      if (parsed) return fail({ code: parsed.code, category: parsed.category, ...(parsed.detail ? { details: { detail: parsed.detail } } : {}) });
      if (e.code === '23505') return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict', details: { detail: e.message } });
      if (e.code === '40001' || e.message.startsWith('CONFLICT')) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
      if (e.code === 'P0002') return fail({ code: 'PLATFORM.NOT_FOUND', category: 'not_found' });
      if (e.code === '23514') return fail({ code: 'PLATFORM.VALUE_INVALID', category: 'validation', details: { detail: e.message } });
      if (e.code === '42501') return fail({ code: 'PLATFORM.FORBIDDEN', category: 'forbidden' });
    }
    throw error;
  }
}
