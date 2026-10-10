/**
 * Real-Postgres harness for module integration tests (33 §7.6, L5; 37 §13). Every test runs inside ONE transaction
 * that is always rolled back, so the shared local stack is never changed (append-only tables cannot be cleaned up
 * any other way). Inside it, each command runs in a SAVEPOINT exactly as `@pantheons/db` `transaction()` runs it in
 * production: the actor's claims (including `aal`) and base role are set, the command runs through
 * `executeCommand` with a real CommandEnvironment (outbox through `platform.append_outbox_envelope`, parameters
 * through `platform.get_parameter`, audit through `platform.record_audit`), and an error result rolls the
 * savepoint back (PLT-1).
 *
 * The environment is assembled here with SQL rather than by importing @pantheons/platform, because module tests
 * may not import another module (33 §2.5 `no-module-to-module`).
 *
 *   const { withRollback, closeDb } = createDbHarness({ name: 'pay', queries });
 *   afterAll(closeDb);
 *   test('pay.… (app side): …', () => withRollback(async (h) => { await h.command(PublishStatement, actor, input); }));
 *
 * Needs DATABASE_URL (default: the local stack, postgresql://postgres:postgres@127.0.0.1:54322/postgres). Run under
 * the database lock (`pantheons-db-lock`, ../../bin/db-lock.js) so a reset by another agent cannot cut a run in half.
 */
import { createDb, PgTransaction, pgAuditRecorder, setLocalRoleStatement, type Db, type TransactionSql } from '@pantheons/db';
import {
  actorClaims,
  baseRoleFor,
  executeCommand,
  executeQuery,
  fail,
  instantFromEpochMs,
  isCommitmentParameterKey,
  ok,
  prepareEvent,
  QueryRegistry,
  toUuid,
  uuidV7FromParts,
  webCryptoRandom,
  type ActorContext,
  type AnyQueryDescriptor,
  type Clock,
  type CommandDefinition,
  type CommandEnvironment,
  type DbRole,
  type DbTransaction,
  type DecisionRecorder,
  type FlagsClient,
  type Instant,
  type ParameterReader,
  type QueryDefinition,
  type ResolvedParameter,
  type Result,
} from '@pantheons/kernel';
import type { z } from 'zod';

export const LOCAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

export interface DbHarnessOptions {
  /** Used in the connection's `application_name` (`<name>-int-tests`). */
  readonly name: string;
  /** The module's query definitions (`registry.ts` `queries`); `ctx.query` to anything else is QUERY_NOT_REGISTERED. */
  readonly queries?: readonly QueryDefinition[];
  /** Defaults to `process.env.DATABASE_URL`, then the local stack. */
  readonly databaseUrl?: string;
  /** Defaults to the system clock (the database's `now()` is real time either way). */
  readonly clock?: Clock;
  /** Defaults to failing closed with `STANDING.KERNEL_NOT_WIRED`, as the composition root does until 18 wires it. */
  readonly decisions?: DecisionRecorder;
  /** Flag values; unknown flags evaluate to `false`. */
  readonly flags?: Readonly<Record<string, boolean | string>>;
  readonly release?: string;
}

export interface Harness {
  /** Runs a command as `actor` in a savepoint; an error result rolls the savepoint back. */
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  /** Runs a registered query as `actor` (RLS applies). */
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  /** Raw SQL as a chosen role: fixtures as `writer_<schema>`, assertions as `app_system` or the actor's base role. */
  sql<T extends Record<string, unknown>>(role: DbRole, text: string, params?: unknown[]): Promise<T[]>;
  /** Raw SQL with an actor's claims and base role set (RLS assertions: "this actor reads nothing"). */
  sqlAs<T extends Record<string, unknown>>(actor: ActorContext, text: string, params?: unknown[]): Promise<T[]>;
  /** The CommandEnvironment of an actor at the current point (subscriber tests: `handler(env, event)`). */
  environment(actor: ActorContext): Promise<CommandEnvironment>;
}

export interface DbHarness {
  readonly withRollback: (fn: (h: Harness) => Promise<void>) => Promise<void>;
  readonly db: () => Db;
  readonly closeDb: () => Promise<void>;
  readonly registry: QueryRegistry;
}

class Rollback extends Error {}

/** Sets the actor's claims and base role on the connection, as `withActor` does. */
export async function enterActor(sql: TransactionSql, actor: ActorContext): Promise<PgTransaction> {
  const role = baseRoleFor(actor);
  await sql`select set_config('request.jwt.claims', ${JSON.stringify(actorClaims(actor))}, true)`;
  await sql.unsafe(setLocalRoleStatement(role));
  return new PgTransaction(sql, actor, role);
}

/** `platform.get_parameter` at an instant; commitment keys fail closed as in `PgParameterReader` (25 owns them). */
export function sqlParameterReader(sql: TransactionSql): ParameterReader {
  return {
    async getParameter<T = unknown>(key: string, at: Instant): Promise<Result<ResolvedParameter<T>>> {
      if (isCommitmentParameterKey(key)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, source: 'commitment' } });
      const rows = await sql<{ value: T; version_no: number; effective_from: Date }[]>`select value, version_no, effective_from from platform.get_parameter(${key}, ${at})`;
      const row = rows[0];
      if (!row) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
      return ok({ key, value: row.value, versionNo: row.version_no, effectiveFrom: instantFromEpochMs(row.effective_from.getTime()), source: 'config' });
    },
  };
}

export function createDbHarness(options: DbHarnessOptions): DbHarness {
  const clock: Clock = options.clock ?? { now: () => instantFromEpochMs(Date.now()) };
  const newId = (): string => uuidV7FromParts(Date.now(), webCryptoRandom.bytes(10));
  const release = options.release ?? 'int-test';
  const decisions: DecisionRecorder = options.decisions ?? { recordDecision: async () => fail({ code: 'STANDING.KERNEL_NOT_WIRED', category: 'internal' }) };
  const flagValues = options.flags ?? {};
  const flags: FlagsClient = {
    evaluate: async (keys) => Object.fromEntries(keys.map((k) => [k, flagValues[k] ?? false])) as never,
  };
  const registry = new QueryRegistry();
  for (const q of options.queries ?? []) registry.register(q);

  let shared: Db | undefined;
  const db = (): Db => {
    shared ??= createDb({ connection: options.databaseUrl ?? process.env['DATABASE_URL'] ?? LOCAL_DATABASE_URL, max: 4, applicationName: `${options.name}-int-tests` });
    return shared;
  };
  const closeDb = async (): Promise<void> => {
    await shared?.close();
    shared = undefined;
  };

  function environment(tx: DbTransaction, actor: ActorContext, sql: TransactionSql): CommandEnvironment {
    const parameters = sqlParameterReader(sql);
    return {
      actor,
      tx,
      clock,
      query: registry.caller({ actor, now: clock.now(), clock, getParameter: (k, at) => parameters.getParameter(k, at), flags }),
      emit: async (descriptor, payload, meta) => {
        const prepared = prepareEvent(descriptor, payload, meta, { emittingModule: descriptor.producer, actor, eventId: newId(), occurredAt: clock.now(), release });
        if (!prepared.ok) return prepared;
        const e = prepared.value;
        // Every typed id in the envelope becomes a uuid, exactly as `PgOutboxWriter` does it in production (26
        // §2.2): the kernel stamps the command's last decision record onto the envelope (`command.ts` meta), and
        // 18's recorder returns a typed `dcr_…`, so leaving that one unconverted failed the insert in tests only.
        const uuidOrNull = (value: string | null | undefined): string | null => (value === null || value === undefined ? null : toUuid(value));
        const envelope = {
          ...e,
          aggregate: { type: e.aggregate.type, id: toUuid(e.aggregate.id) },
          actor: { ...e.actor, id: uuidOrNull(e.actor.id) },
          tenant_id: uuidOrNull(e.tenant_id),
          subject_practitioner_id: uuidOrNull(e.subject_practitioner_id),
          decision_record_id: uuidOrNull(e.decision_record_id),
        };
        const rows = await sql<{ id: string; aggregate_seq: bigint }[]>`select id, aggregate_seq from platform.append_outbox_envelope(${sql.json(envelope as never)}, ${descriptor.isUrgent})`;
        const row = rows[0];
        if (!row) return fail({ code: 'PLATFORM.OUTBOX_APPEND_FAILED', category: 'internal' });
        return ok({ id: row.id, type: descriptor.type, version: descriptor.version, aggregateSeq: Number(row.aggregate_seq) });
      },
      decisions,
      audit: pgAuditRecorder,
      parameters,
      flags,
    };
  }

  async function withRollback(fn: (h: Harness) => Promise<void>): Promise<void> {
    try {
      await db().sql.begin(async (root) => {
        const harness: Harness = {
          async command(definition, actor, input) {
            let result: Result<never> | undefined;
            try {
              await root.savepoint(async (sp) => {
                const tx = await enterActor(sp, actor);
                result = (await executeCommand(definition, environment(tx, actor, sp), input)) as Result<never>;
                if (!result.ok) throw new Rollback();
              });
            } catch (error) {
              if (!(error instanceof Rollback)) throw error;
            }
            return result as never;
          },
          async query(descriptor, actor, input) {
            const tx = await enterActor(root, actor);
            const definition = registry.get(descriptor.name);
            if (!definition) throw new Error(`query ${descriptor.name} is not registered with this harness`);
            const env = environment(tx, actor, root);
            return executeQuery(definition, { actor, tx, now: clock.now(), clock, query: env.query, getParameter: (k, at) => env.parameters.getParameter(k, at), flags }, input) as never;
          },
          async sql(role, text, params = []) {
            await root.unsafe(setLocalRoleStatement(role));
            return (await root.unsafe(text, params as never[])) as never;
          },
          async sqlAs(actor, text, params = []) {
            await enterActor(root, actor);
            return (await root.unsafe(text, params as never[])) as never;
          },
          async environment(actor) {
            const tx = await enterActor(root, actor);
            return environment(tx, actor, root);
          },
        };
        await fn(harness);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  }

  return { withRollback, db, closeDb, registry };
}
