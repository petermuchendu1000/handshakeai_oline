/**
 * Calling a Standing kernel SQL function (`standing.record_decision`, `standing.attach_evidence`, …) inside the
 * caller's transaction (18 §4: kernel calls run as `security definer` functions that every `writer_<module>` may
 * execute). Two things make this safe to do from any command:
 *
 *   - the call runs in a SAVEPOINT, so a guard failure (`standing.fail` raises `STANDING.<REASON>` with SQLSTATE
 *     P0001) comes back as an error Result without aborting the caller's transaction; the caller's command then
 *     returns that Result and its runner rolls everything back (PLT-1);
 *   - it runs as `writer_<calling module>`: inside `ctx.asWriter` the role is already that writer; outside it the
 *     role is switched for the one statement and back (00 §5.2). A writer of another module is never assumed.
 */
import { setLocalRoleStatement, sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, type DbRole, type DbTransaction, type Result, type SchemaName } from '@pantheons/kernel';
import { parseKernelFailure } from '../domain/errors';

const BASE_ROLES: ReadonlySet<string> = new Set(['anon', 'authenticated', 'app_system', 'app_retention']);

/** The role the transaction is in right now (`set local role` state). */
export async function currentRole(tx: DbTransaction): Promise<string> {
  const rows = await sqlOf(tx)<{ role: string }[]>`select coalesce(nullif(current_setting('role', true), 'none'), current_user::text) as role`;
  return rows[0]?.role ?? '';
}

/** `writer_<schema>` → schema; anything else → null. */
export function writerModule(role: string): SchemaName | null {
  const m = /^writer_([a-z]+)$/.exec(role);
  return (m?.[1] as SchemaName | undefined) ?? null;
}

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
}

function asKernelFailure(error: unknown): Result<never> | null {
  const e = error as PgErrorLike;
  if (typeof e?.message !== 'string' || typeof e.code !== 'string' || !/^(P0001|P0002|22023|42501|40001|23505)$/.test(e.code)) return null;
  const parsed = parseKernelFailure(e.message);
  if (!parsed) return null;
  return fail({ code: parsed.spec.code, category: parsed.spec.category, ...(parsed.detail ? { details: { detail: parsed.detail } } : {}) });
}

/**
 * Runs `fn` as `writer_<module>` in a savepoint. Kernel guard failures become error Results; anything else is a
 * bug and is rethrown (the transaction rolls back).
 */
export async function withKernelCall<T>(tx: DbTransaction, module: SchemaName, fn: (sql: TransactionSql) => Promise<T>): Promise<Result<T>> {
  const sql = sqlOf(tx);
  const role = await currentRole(tx);
  const writer = `writer_${module}` as const;
  const switchRole = writerModule(role) === null;
  try {
    const value = (await sql.savepoint(async (sp) => {
      if (switchRole) await sp.unsafe(setLocalRoleStatement(writer));
      const out = await fn(sp);
      if (switchRole) await sp.unsafe(BASE_ROLES.has(role) ? setLocalRoleStatement(role as DbRole) : 'reset role');
      return out;
    })) as T;
    return { ok: true, value };
  } catch (error) {
    const failure = asKernelFailure(error);
    if (failure) return failure;
    throw error;
  }
}
