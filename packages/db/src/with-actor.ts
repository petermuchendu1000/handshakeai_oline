/**
 * `db.withActor` and `asWriter` (00 §5.2, ADR-0016, 30 §4.5): the ONLY code that issues
 * `set local role`. Every server query runs inside one of these transactions, so RLS applies.
 *
 *   await withActor(db, actor, async (tx) => {
 *     const view = await queries.getStatement(tx, input);          // role authenticated, RLS applies
 *     await tx.asWriter('pay', async (w) => commands.publish(w, input)); // writer_pay, then back
 *   });
 */
import {
  SCHEMAS,
  actorClaims,
  baseRoleFor,
  isSchemaName,
  type ActorContext,
  type BaseDbRole,
  type DbRole,
  type DbTransaction,
  type Result,
  type SchemaName,
} from '@pantheons/kernel';
import type { Db, TransactionSql } from './client';

/** Statement timeouts (30 §4.5): 15 s for request roles, 120 s for jobs and retention. */
export const STATEMENT_TIMEOUT_MS: Readonly<Record<'request' | 'job', number>> = { request: 15_000, job: 120_000 };

const ALLOWED_ROLES: ReadonlySet<string> = new Set<DbRole>([
  'anon',
  'authenticated',
  'app_system',
  'app_retention',
  ...SCHEMAS.map((s) => `writer_${s}` as const),
]);

/** Roles are identifiers, not parameters; only the allowlist of 00 §5.2 can ever be interpolated. */
export function setLocalRoleStatement(role: DbRole): string {
  if (!ALLOWED_ROLES.has(role)) throw new Error(`Role ${role} is not one app_server may assume (00 §5.2)`);
  return `set local role ${role}`;
}

export class PgTransaction implements DbTransaction {
  readonly #base: DbRole;

  constructor(
    readonly sql: TransactionSql,
    readonly actor: ActorContext,
    readonly role: DbRole,
    base?: DbRole,
  ) {
    this.#base = base ?? role;
  }

  /** `set local role writer_<schema>` for the callback, then back to the transaction's base role. */
  async asWriter<T>(schema: SchemaName, fn: (writer: DbTransaction) => Promise<T>): Promise<T> {
    if (!isSchemaName(schema)) throw new Error(`Unknown schema ${String(schema)}`);
    if (this.role !== this.#base) throw new Error('asWriter cannot be nested');
    await this.sql.unsafe(setLocalRoleStatement(`writer_${schema}`));
    try {
      return await fn(new PgTransaction(this.sql, this.actor, `writer_${schema}`, this.#base));
    } finally {
      await this.sql.unsafe(setLocalRoleStatement(this.#base));
    }
  }

  /**
   * `app_retention` for the retention executor and registered erasers only (00 §5.2). Reachable only
   * from a system actor (30 §4.5: a session-bound request cannot reach it).
   */
  async asRetention<T>(fn: (retention: DbTransaction) => Promise<T>): Promise<T> {
    if (this.actor.kind !== 'system') throw new Error('app_retention is reachable only from system actors (30 §4.5)');
    await this.sql.unsafe(setLocalRoleStatement('app_retention'));
    try {
      return await fn(new PgTransaction(this.sql, this.actor, 'app_retention', this.#base));
    } finally {
      await this.sql.unsafe(setLocalRoleStatement(this.#base));
    }
  }
}

/** The driver handle behind a kernel DbTransaction, for module `infra/` SQL. */
export function sqlOf(tx: DbTransaction): TransactionSql {
  if (!(tx instanceof PgTransaction)) throw new Error('Not a @pantheons/db transaction');
  return tx.sql;
}

async function prepare(sql: TransactionSql, actor: ActorContext): Promise<BaseDbRole> {
  const role = baseRoleFor(actor);
  const timeout = role === 'app_system' ? STATEMENT_TIMEOUT_MS.job : STATEMENT_TIMEOUT_MS.request;
  await sql`select set_config('request.jwt.claims', ${JSON.stringify(actorClaims(actor))}, true)`;
  await sql`select set_config('statement_timeout', ${String(timeout)}, true)`;
  await sql.unsafe(setLocalRoleStatement(role));
  return role;
}

/** Opens a transaction as the actor: JWT claims set, role switched, RLS in force. Commits when `fn` resolves. */
export async function withActor<T>(db: Db, actor: ActorContext, fn: (tx: PgTransaction) => Promise<T>): Promise<T> {
  return (await db.sql.begin(async (sql) => {
    const role = await prepare(sql, actor);
    return fn(new PgTransaction(sql, actor, role));
  })) as T;
}

class RollbackSignal<E> extends Error {
  constructor(readonly result: Result<never, E>) {
    super('rollback');
  }
}

/**
 * Like withActor, for commands that return a Result: an error result rolls the whole transaction
 * back (state, outbox rows and Decision Record together, 26 PLT-1) and is returned unchanged.
 */
export async function transaction<T, E>(db: Db, actor: ActorContext, fn: (tx: PgTransaction) => Promise<Result<T, E>>): Promise<Result<T, E>> {
  try {
    return await withActor(db, actor, async (tx) => {
      const result = await fn(tx);
      if (!result.ok) throw new RollbackSignal<E>(result);
      return result;
    });
  } catch (error) {
    if (error instanceof RollbackSignal) return error.result as Result<T, E>;
    throw error;
  }
}
