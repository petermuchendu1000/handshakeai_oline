/**
 * SQL helpers for module 13's infra (37 §2 "SQL lives in infra/"). The labs triggers enforce Rule Lock, Rate Lock,
 * the SOW and invoice guards for every role (13 §6.2); `guarded` runs a statement in a SAVEPOINT so a trigger's
 * `LABS.<REASON>` exception comes back as a Result the command can return, without aborting the transaction.
 */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import { instantFromEpochMs, ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { isLabsReason, labsFail } from '../domain/errors';

export { sqlOf };
export type { TransactionSql };

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
  readonly constraint_name?: string;
}

/** Maps a database error to a LABS failure, or null when it is not an expected guard (a bug: rethrow). */
export function labsFailureFromDbError(error: unknown): Result<never> | null {
  const e = error as PgErrorLike;
  const message = typeof e?.message === 'string' ? e.message : '';
  const m = /^LABS\.([A-Z_]+)/.exec(message);
  if (m && isLabsReason(m[1] ?? '')) return labsFail(m[1] as never, { guard: message.slice(0, 300) });
  if (e?.code === '23505') return labsFail('CONFLICT', { constraint: e.constraint_name ?? null });
  return null;
}

/** Runs `fn` in a savepoint; a labs guard exception or a unique violation becomes a failure Result. */
export async function guarded<T>(tx: DbTransaction, fn: (sql: TransactionSql) => Promise<T>): Promise<Result<T>> {
  try {
    const value = (await sqlOf(tx).savepoint(async (sp) => fn(sp as unknown as TransactionSql))) as T;
    return ok(value);
  } catch (error) {
    const failure = labsFailureFromDbError(error);
    if (failure) return failure;
    throw error;
  }
}

export function iso(d: Date | string | null | undefined): Instant | null {
  if (d === null || d === undefined) return null;
  if (typeof d === 'string') return instantFromEpochMs(Date.parse(d));
  return instantFromEpochMs(d.getTime());
}

export function isoReq(d: Date | string): Instant {
  return iso(d) as Instant;
}

/** Civil dates are selected as `::text`; this keeps a string or null. */
export function civil(d: string | null | undefined): string | null {
  return d ?? null;
}

export function big(v: bigint | number | string | null | undefined): bigint | null {
  if (v === null || v === undefined) return null;
  return typeof v === 'bigint' ? v : BigInt(v);
}

export function bigStr(v: bigint | number | string | null | undefined): string | null {
  const b = big(v);
  return b === null ? null : b.toString();
}

/** A bigint as a SQL parameter (decimal text; Postgres casts it to the column type). */
export function b(v: bigint | null | undefined): string | null {
  return v === null || v === undefined ? null : v.toString();
}
