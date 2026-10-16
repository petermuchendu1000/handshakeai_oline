/**
 * 23's real-Postgres harness, the shape 14/13 use (one rolled-back transaction per test, a SAVEPOINT per command,
 * real outbox, audit and `platform.get_parameter` reads):
 *   - commitment parameters (`C19.…`) are 25's and fail closed in the shared reader; tests supply them through
 *     `commitments`;
 *   - a DecisionRecorder stand-in returns fresh DR ids, so 23's own rules are tested without 18's published
 *     reason-code taxonomy (18 tests its recorder; the composition root wires the real one).
 * Upstream queries of other modules are registered as fakes per test (`fake`), because a module test may not
 * import another module (33 §2.5).
 */
import { execFileSync } from 'node:child_process';
import { createDb, pgAuditRecorder, setLocalRoleStatement, type Db, type TransactionSql } from '@pantheons/db';
import {
  defineQuery,
  executeCommand,
  executeQuery,
  fail,
  formatTypedId,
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
  type FlagsClient,
  type Instant,
  type ParameterReader,
  type QueryDefinition,
  type RecordDecisionInput,
  type ResolvedParameter,
  type Result,
} from '@pantheons/kernel';
import { enterActor, sqlIdempotencyStore } from '@pantheons/testing/db';
import type { z } from 'zod';
import { queries } from '../../src/registry';

export const DATABASE_URL = process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const clock: Clock = { now: () => instantFromEpochMs(Date.now()) };
const newId = (): string => uuidV7FromParts(Date.now(), webCryptoRandom.bytes(10));

let shared: Db | undefined;
export const db = (): Db => (shared ??= createDb({ connection: DATABASE_URL, max: 4, applicationName: 'content-int-tests' }));
export async function closeDb(): Promise<void> {
  await shared?.close();
  shared = undefined;
}

/**
 * The shared pgTAP fixture helpers (`tests.make_practitioner`, `tests.make_staff`, …) live in the `tests` schema,
 * which `supabase/tests/database/000_setup.sql` creates and `supabase db reset` drops. Another agent resetting the
 * stack therefore leaves the schema missing until someone runs the pgTAP suite again, which would make this suite
 * fail for a reason that has nothing to do with the module. Applying the setup file here makes the harness
 * self-sufficient: it is the same file `supabase test db` applies, and it recreates the schema from scratch.
 */
export async function ensureTestFixtures(): Promise<void> {
  const present = await db().sql<{ ok: boolean }[]>`select true as ok from pg_catalog.pg_namespace where nspname = 'tests'`;
  if (present.length > 0) return;
  const setup = new URL('../../../../supabase/tests/database/000_setup.sql', import.meta.url).pathname;
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-q', '-f', setup, DATABASE_URL], { stdio: 'pipe' });
}

export interface World {
  commitments: Record<string, number>;
  flags: Record<string, boolean>;
  upstream: Map<string, (input: unknown, actor: ActorContext) => unknown>;
  decisions: RecordDecisionInput[];
}

export interface Harness {
  world: World;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  sql<T extends Record<string, unknown>>(role: DbRole | 'postgres', text: string, params?: unknown[]): Promise<T[]>;
  sqlAs<T extends Record<string, unknown>>(actor: ActorContext, text: string, params?: unknown[]): Promise<T[]>;
  environment(actor: ActorContext): Promise<CommandEnvironment>;
  /** Registers a fake for another module's query (by descriptor). */
  fake<D extends AnyQueryDescriptor>(descriptor: D, answer: (input: z.output<D['input']>, actor: ActorContext) => z.input<D['output']>): void;
}

function parameters(sql: TransactionSql, world: World): ParameterReader {
  return {
    async getParameter<T = unknown>(key: string, at: Instant): Promise<Result<ResolvedParameter<T>>> {
      if (isCommitmentParameterKey(key)) {
        if (!(key in world.commitments)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, source: 'commitment' } });
        return ok({ key, value: world.commitments[key] as T, versionNo: 1, effectiveFrom: at, source: 'commitment' });
      }
      const rows = await sql<{ value: T; version_no: number; effective_from: Date }[]>`select value, version_no, effective_from from platform.get_parameter(${key}, ${at})`;
      const row = rows[0];
      if (!row) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
      return ok({ key, value: row.value, versionNo: row.version_no, effectiveFrom: instantFromEpochMs(row.effective_from.getTime()), source: 'config' });
    },
  };
}

class Rollback extends Error {}

export async function withRollback(fn: (h: Harness) => Promise<void>, seed: Partial<World> = {}): Promise<void> {
  const world: World = { commitments: { 'C19.terms_change_notice_days': 30, ...(seed.commitments ?? {}) }, flags: seed.flags ?? {}, upstream: new Map(), decisions: [] };
  const registry = new QueryRegistry();
  for (const q of queries) registry.register(q);
  const fakes = new Map<string, QueryDefinition>();
  const caller = (base: Parameters<QueryRegistry['caller']>[0]) => {
    const own = registry.caller(base);
    const call: ReturnType<QueryRegistry['caller']> = async (descriptor, tx, input) => {
      const fake = fakes.get(descriptor.name);
      if (fake) return executeQuery(fake, { ...base, tx, query: call }, input) as never;
      return own(descriptor, tx, input);
    };
    return call;
  };
  const flags: FlagsClient = { evaluate: async (keys) => Object.fromEntries(keys.map((k) => [k, world.flags[k] ?? false])) as never };
  function environment(tx: DbTransaction, actor: ActorContext, sql: TransactionSql): CommandEnvironment {
    const params = parameters(sql, world);
    return {
      actor, tx, clock,
      query: caller({ actor, now: clock.now(), clock, getParameter: (k, at) => params.getParameter(k, at), flags }),
      emit: async (descriptor, payload, meta) => {
        const prepared = prepareEvent(descriptor, payload, meta, { emittingModule: descriptor.producer, actor, eventId: newId(), occurredAt: clock.now(), release: 'int-test' });
        if (!prepared.ok) return prepared;
        const e = prepared.value;
        const envelope = { ...e, aggregate: { type: e.aggregate.type, id: toUuid(e.aggregate.id) }, actor: { ...e.actor, id: e.actor.id === null ? null : toUuid(e.actor.id) }, subject_practitioner_id: e.subject_practitioner_id === null ? null : toUuid(e.subject_practitioner_id) };
        const rows = await sql<{ id: string; aggregate_seq: bigint }[]>`select id, aggregate_seq from platform.append_outbox_envelope(${sql.json(envelope as never)}, ${descriptor.isUrgent})`;
        const row = rows[0];
        return row ? ok({ id: row.id, type: descriptor.type, version: descriptor.version, aggregateSeq: Number(row.aggregate_seq) }) : fail({ code: 'PLATFORM.OUTBOX_APPEND_FAILED', category: 'internal' });
      },
      decisions: {
        recordDecision: async (input) => {
          world.decisions.push(input);
          // The REAL recorder answers a typed id (`standing/infra/decision-recorder.ts` returns
          // `formatTypedId('dcr', …)`), so this fake must too. A fake that answers a bare uuid has already done the
          // conversion the production code owes, and the suite then proves nothing about every uuid sink the id
          // reaches — the column, the audit row and the outbox envelope.
          const id = formatTypedId('dcr', crypto.randomUUID());
          return ok({ decisionRecordId: id, ref: `DR-2026-10-09-${String(world.decisions.length).padStart(6, '0')}` });
        },
      },
      audit: pgAuditRecorder,
      parameters: params,
      flags,
      // 26's ClaimIdempotencyKey/CompleteIdempotencyKey (26 §4.9 item 3): `executeCommand` claims a declared
      // `idempotencyKey` around the handler, and refuses the command when this is absent (ADR-0042).
      idempotency: sqlIdempotencyStore(),
    };
  }
  try {
    await db().sql.begin(async (root) => {
      const h: Harness = {
        world,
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
          let out: Result<never> | undefined;
          await root.savepoint(async (sp) => {
            const tx = await enterActor(sp, actor);
            const env = environment(tx, actor, sp);
            out = (await env.query(descriptor, tx, input)) as never;
          });
          return out as never;
        },
        async sql(role, text, params = []) {
          await root.unsafe(role === 'postgres' ? 'reset role' : setLocalRoleStatement(role));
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
        fake(descriptor, answer) {
          fakes.set(descriptor.name, defineQuery(descriptor, { handler: async (ctx, input) => ok(answer(input as never, ctx.actor)) }) as QueryDefinition);
        },
      };
      await fn(h);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}


