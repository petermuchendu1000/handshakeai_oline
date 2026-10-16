/**
 * Savepoints that turn a database guard's `raise` into a Result, so a trigger reads like the domain rule it
 * backs up (the same helper 14, 21, 25 and 26 carry: `modules/staffing/src/infra/db.ts`).
 *
 * Why this exists rather than a bare `try`/`catch` around the statement: catching a `PostgresError` in
 * JavaScript does not un-abort the **Postgres** transaction. The command then returns a tidy `fail(...)`, and
 * the very next statement — `asWriter`'s own `set local role` restore, which only runs when the body
 * *succeeded* (`packages/db/src/with-actor.ts:81`) — raises `25P02 in_failed_sql_transaction` and the caller
 * receives `IAM.INTERNAL {"sqlstate":"25P02"}` with the real code gone. Measured on
 * `iam.ChangeLabMemberRole`: the I-10-08 last-admin guard arrived as `IAM.INTERNAL`, and on a direct SQL
 * write it escaped the command entirely as an uncaught `PostgresError: IAM.LAST_ADMIN`.
 *
 * Inside a savepoint the rollback is to the savepoint, so the transaction stays usable and the typed failure
 * survives.
 */
import { PgTransaction, sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, type DbTransaction, type ErrorCode, type Result } from '@pantheons/kernel';
import { IAM_ERRORS } from '../domain/errors';

export type Sql = TransactionSql;
export const sql = (tx: DbTransaction): Sql => sqlOf(tx);

/** The `IAM.X` / `PLATFORM.X` code at the start of a database exception message, if any. */
export function databaseCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error);
  const m = /^((?:IAM|PLATFORM|STANDING)\.[A-Z_]+)/.exec(message);
  return m ? (m[1] as string) : null;
}

/** A documented error for a database refusal; an unknown code becomes `precondition` with the code kept. */
export function errorFor(code: string, details?: Record<string, unknown>): Result<never> {
  const known = Object.values(IAM_ERRORS).find((e) => e.code === code);
  if (known) return fail({ ...known, ...(details ? { details } : {}) });
  return fail({ code: code as ErrorCode, category: 'precondition', ...(details ? { details } : {}) });
}

/**
 * Runs `fn` inside a savepoint. A database exception whose message carries a module code rolls the savepoint
 * back and comes back as that error; anything else is a bug and is rethrown (the command's transaction then
 * rolls back). An error `Result` from `fn` itself also rolls the savepoint back, so a refusal never leaves a
 * partial write behind.
 */
export async function guarded<T>(tx: DbTransaction, fn: (inner: DbTransaction) => Promise<Result<T>>): Promise<Result<T>> {
  let outcome: Result<T> | undefined;
  class Abort extends Error {}
  try {
    await sql(tx).savepoint(async (sp) => {
      outcome = await fn(new PgTransaction(sp, tx.actor, tx.role));
      if (!outcome.ok) throw new Abort();
    });
  } catch (error) {
    if (error instanceof Abort) return outcome as Result<T>;
    const code = databaseCode(error);
    if (code === null) throw error;
    return errorFor(code);
  }
  return outcome as Result<T>;
}
