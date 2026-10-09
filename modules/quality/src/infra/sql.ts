/**
 * SQL helpers for Quality's repositories: the postgres.js handle of a transaction, mapping of the schema's guard
 * exceptions (`QUALITY.<REASON>: …`, SQLSTATE 23001 restrict_violation) to error Results, erasable texts (00 §8.4)
 * and typed-ID helpers. One function per statement lives in the area files beside this one.
 */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, toUuid, type DbTransaction, type Result } from '@pantheons/kernel';
import { sha256Hex } from '../domain/crypto';
import { parseGuardMessage, QUALITY_ERRORS } from '../domain/errors';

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
  if (typeof e?.message !== 'string') return null;
  const parsed = parseGuardMessage(e.message);
  if (parsed) return fail({ code: parsed.code, category: parsed.category, details: { guard: parsed.detail.slice(0, 200) } });
  if (e.code === '23505') return fail({ code: QUALITY_ERRORS.invalidTransition.code, category: 'conflict', details: { constraint: e.constraint_name ?? 'unique' } });
  if (e.code === '23514') return fail({ code: 'QUALITY.CONSTRAINT_VIOLATED', category: 'validation', details: { constraint: e.constraint_name ?? 'check' } });
  return null;
}

/**
 * Runs `fn` in a savepoint so a guard refusal leaves the command's transaction usable and comes back as an error
 * Result (the command then returns it and the runner rolls everything back, PLT-1).
 */
export async function guarded<T>(tx: DbTransaction, fn: (sql: Sql) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return (await q(tx).savepoint(async (sp) => {
      const result = await fn(sp);
      // Deferred guards (C10 challenge window, challenge completeness) fire here, inside the savepoint.
      if (result.ok) await sp`set constraints all immediate`;
      return result;
    })) as Result<T>;
  } catch (error) {
    const mapped = guardFailure(error);
    if (mapped) return mapped;
    throw error;
  }
}

/** Stores an erasable body once by hash (`quality.quality_texts`, on conflict do nothing); returns the hash. */
export async function storeText(sql: Sql, body: string, labOrgId: string | null): Promise<string> {
  const hash = sha256Hex(body);
  await sql`insert into quality.quality_texts (text_sha256, lab_org_id, body) values (${hash}, ${labOrgId}, ${body}) on conflict (text_sha256) do nothing`;
  return hash;
}

/** UUID of a typed ID or UUID string. */
export const uuid = (value: string): string => toUuid(value);
export const uuidOrNull = (value: string | null | undefined): string | null => (value === null || value === undefined ? null : toUuid(value));

/** ISO string of a Date or null. */
export const iso = (d: Date | string | null | undefined): string | null => (d === null || d === undefined ? null : d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/** Advisory transaction lock on a text key (one preparer / one run per scope). */
export async function lockKey(sql: Sql, key: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
