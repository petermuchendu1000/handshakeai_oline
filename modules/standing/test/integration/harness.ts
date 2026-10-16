/**
 * Real-Postgres harness for Standing integration tests (copied from modules/iam, with the real Standing kernel recorder) (33 §7.6, L5). Every test runs inside ONE transaction that is
 * always rolled back, so the shared local stack is never changed (append-only tables cannot be cleaned up any
 * other way). Inside it, each command runs in a SAVEPOINT exactly as `transaction()` runs it in production: the
 * actor's claims and base role are set, the command is executed through `executeCommand` with a real
 * CommandEnvironment (outbox through `platform.append_outbox_envelope`, parameters through
 * `platform.get_parameter`), and an error result rolls the savepoint back (PLT-1).
 *
 * The environment is assembled here with SQL rather than by importing @pantheons/platform, because module tests may
 * not import another module (33 §2.5 `no-module-to-module`). Proposed home: `@pantheons/testing/db`.
 * Needs DATABASE_URL (the local stack: postgresql://postgres:postgres@127.0.0.1:54322/postgres).
 */
import { createDb, PgTransaction, pgAuditRecorder, setLocalRoleStatement, type Db, type TransactionSql } from '@pantheons/db';
import {
  actorClaims,
  baseRoleFor,
  executeCommand,
  executeQuery,
  fail,
  instantFromEpochMs,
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
  type QueryDefinition,
  type Result,
} from '@pantheons/kernel';
import { sqlIdempotencyStore } from '@pantheons/testing/db';
import type { z } from 'zod';
import { queries } from '../../src/registry';
import { createDecisionRecorder, type RecordingCommand } from '../../src/registry';

export const DATABASE_URL = process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

const clock: Clock = { now: () => instantFromEpochMs(Date.now()) };
const newId = () => uuidV7FromParts(Date.now(), webCryptoRandom.bytes(10));

let shared: Db | undefined;
export function db(): Db {
  shared ??= createDb({ connection: DATABASE_URL, max: 4, applicationName: 'standing-int-tests' });
  return shared;
}

export async function closeDb(): Promise<void> {
  await shared?.close();
  shared = undefined;
}

const registry = new QueryRegistry();
for (const q of queries) registry.register(q as QueryDefinition);

async function enterActor(sql: TransactionSql, actor: ActorContext): Promise<PgTransaction> {
  const role = baseRoleFor(actor);
  await sql`select set_config('request.jwt.claims', ${JSON.stringify(actorClaims(actor))}, true)`;
  await sql.unsafe(setLocalRoleStatement(role));
  return new PgTransaction(sql, actor, role);
}

/**
 * Commitment parameters (`C<n>.*`) live in 25 and the production reader does not route them yet (reported); tests
 * set the values they need here, per test (cleared by `withRollback`).
 */
const overrides = new Map<string, unknown>();
export function setTestParameter(key: string, value: unknown): void {
  overrides.set(key, value);
}

/** Other modules' queries a test needs (fakes standing in for 10, 22): registered once per process. */
export function registerTestQuery(definition: QueryDefinition): void {
  if (!registry.get(definition.descriptor.name)) registry.register(definition);
}

function environment(tx: DbTransaction, actor: ActorContext, sql: TransactionSql, bound?: RecordingCommand): CommandEnvironment {
  const parameters = {
    async getParameter<T>(key: string, at: string): Promise<Result<{ key: string; value: T; versionNo: number; effectiveFrom: never; source: 'config' }>> {
      if (overrides.has(key)) return ok({ key, value: overrides.get(key) as T, versionNo: 1, effectiveFrom: instantFromEpochMs(0) as never, source: 'config' as const });
      const rows = await sql<{ value: T; version_no: number; effective_from: Date }[]>`select value, version_no, effective_from from platform.get_parameter(${key}, ${at})`;
      const row = rows[0];
      if (!row) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
      return ok({ key, value: row.value, versionNo: row.version_no, effectiveFrom: instantFromEpochMs(row.effective_from.getTime()) as never, source: 'config' as const });
    },
  };
  const flags = { evaluate: async <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, false])) as Record<K, boolean> };
  return {
    actor,
    tx,
    clock,
    query: registry.caller({ actor, now: clock.now(), clock, getParameter: parameters.getParameter as never, flags }),
    emit: async (descriptor, payload, meta) => {
      const prepared = prepareEvent(descriptor, payload, meta, { emittingModule: descriptor.producer, actor, eventId: newId(), occurredAt: clock.now(), release: 'int-test' });
      if (!prepared.ok) return prepared;
      const e = prepared.value;
      const envelope = {
        ...e,
        aggregate: { type: e.aggregate.type, id: toUuid(e.aggregate.id) },
        actor: { ...e.actor, id: e.actor.id === null ? null : toUuid(e.actor.id) },
        subject_practitioner_id: e.subject_practitioner_id === null ? null : toUuid(e.subject_practitioner_id),
        // The command context stamps its recorded DR here as a typed id; append_outbox_envelope casts it to uuid.
        decision_record_id: e.decision_record_id === null ? null : toUuid(e.decision_record_id),
        causation_id: e.causation_id === null ? null : toUuid(e.causation_id),
      };
      const rows = await sql<{ id: string; aggregate_seq: bigint }[]>`select id, aggregate_seq from platform.append_outbox_envelope(${sql.json(envelope as never)}, ${descriptor.isUrgent})`;
      const row = rows[0];
      if (!row) return fail({ code: 'PLATFORM.OUTBOX_APPEND_FAILED', category: 'internal' });
      return ok({ id: row.id, type: descriptor.type, version: descriptor.version, aggregateSeq: Number(row.aggregate_seq) });
    },
    decisions: createDecisionRecorder({ tx, actor, ids: { newId: newId as never }, now: () => clock.now(), parameters: parameters as never, release: 'int-test', ...(bound ? { bound } : {}) }),
    audit: pgAuditRecorder,
    parameters: parameters as never,
    flags,
    // 26's ClaimIdempotencyKey/CompleteIdempotencyKey (26 §4.9 item 3): `executeCommand` claims a declared
    // `idempotencyKey` around the handler, and refuses the command when this is absent (ADR-0049).
    idempotency: sqlIdempotencyStore(),
  };
}

class Rollback extends Error {}

export interface Harness {
  /** Runs a command as `actor` in a savepoint; an error result rolls the savepoint back. */
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  /** Runs a registered query as `actor`. */
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  /** Raw SQL as a chosen role (fixtures and assertions); `app_system` reads every iam and platform table. */
  sql<T extends Record<string, unknown>>(role: DbRole, text: string, params?: unknown[]): Promise<T[]>;
  /** Fixture SQL as the migration owner (`reset role`): reference rows no request role may write. */
  admin<T extends Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** The CommandEnvironment of an actor at the current savepoint (for subscriber tests). */
  environment(actor: ActorContext, bound?: RecordingCommand): Promise<CommandEnvironment>;
}

/** One test = one transaction, always rolled back. */
export async function withRollback(fn: (h: Harness) => Promise<void>): Promise<void> {
  overrides.clear();
  try {
    await db().sql.begin(async (root) => {
      const harness: Harness = {
        async command(definition, actor, input) {
          let result: Result<never> | undefined;
          try {
            await root.savepoint(async (sp) => {
              const tx = await enterActor(sp, actor);
              result = (await executeCommand(definition, environment(tx, actor, sp, { module: definition.module, command: definition.name }), input)) as Result<never>;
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
          if (!definition) throw new Error(`query ${descriptor.name} not registered`);
          return executeQuery(definition, { actor, tx, now: clock.now(), clock, query: environment(tx, actor, root).query, getParameter: environment(tx, actor, root).parameters.getParameter.bind(null) as never, flags: environment(tx, actor, root).flags }, input) as never;
        },
        async sql(role, text, params = []) {
          await root.unsafe(setLocalRoleStatement(role));
          return (await root.unsafe(text, params as never[])) as never;
        },
        async admin(text, params = []) {
          await root.unsafe('reset role');
          return (await root.unsafe(text, params as never[])) as never;
        },
        async environment(actor, bound) {
          const tx = await enterActor(root, actor);
          return environment(tx, actor, root, bound);
        },
      };
      await fn(harness);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

/** Fresh identifiers and 64-hex hashes for fixtures (no real personal data, 33 §3.5 canaries). */
export function fixtureIds() {
  return { userId: crypto.randomUUID(), sessionId: crypto.randomUUID(), correlationId: crypto.randomUUID() };
}

export function hex64(seed: string): string {
  let out = '';
  for (let i = 0; out.length < 64; i += 1) out += (seed.charCodeAt(i % seed.length) * (i + 7)).toString(16).padStart(2, '0');
  return out.slice(0, 64);
}

export function anonymous(correlationId = crypto.randomUUID()): ActorContext {
  return { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
}
