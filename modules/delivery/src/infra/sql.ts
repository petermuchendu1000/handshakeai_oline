/**
 * SQL helpers for Delivery's repositories: the postgres.js handle of a transaction, mapping of the schema's guard
 * exceptions (`DELIVERY.<REASON>: …`, SQLSTATE 23001 restrict_violation) and constraint violations to error Results,
 * and typed-ID helpers. One function per statement lives in the area files beside this one.
 */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, toUuid, type DbTransaction, type Result } from '@pantheons/kernel';
import { DELIVERY_ERRORS } from '../domain/errors';

export type Sql = TransactionSql;
export const q = (tx: DbTransaction): Sql => sqlOf(tx);

interface PgError {
  readonly code?: string;
  readonly message?: string;
  readonly constraint_name?: string;
}

/** A database error that is an expected guard refusal, as a Result; anything else is rethrown (a bug). */
export function guardFailure(error: unknown): Result<never> | null {
  const e = error as PgError;
  const msg = typeof e?.message === 'string' ? e.message : '';
  const m = /^(DELIVERY\.[A-Z_]+):/.exec(msg);
  if (m) return fail({ code: m[1] as `${string}.${string}`, category: e.code === '23001' ? 'conflict' : 'precondition', details: { guard: msg.slice(0, 200) } });
  if (e.code === '23505') return fail({ code: DELIVERY_ERRORS.invalidTransition.code, category: 'conflict', details: { constraint: e.constraint_name ?? 'unique' } });
  if (e.code === '23514') return fail({ code: 'DELIVERY.CONSTRAINT_VIOLATED', category: 'validation', details: { constraint: e.constraint_name ?? 'check' } });
  return null;
}

/** Runs `fn` in a savepoint so a guard refusal leaves the transaction usable and comes back as an error Result. */
export async function guarded<T>(tx: DbTransaction, fn: (sql: Sql) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return (await q(tx).savepoint(async (sp) => fn(sp))) as Result<T>;
  } catch (error) {
    const mapped = guardFailure(error);
    if (mapped) return mapped;
    throw error;
  }
}

export const uuid = (value: string): string => toUuid(value);
export const uuidOrNull = (value: string | null | undefined): string | null => (value === null || value === undefined ? null : toUuid(value));
export const iso = (d: Date | string | null | undefined): string | null => (d === null || d === undefined ? null : d instanceof Date ? d.toISOString() : new Date(d).toISOString());
