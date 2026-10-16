/**
 * Vetting's real-Postgres harness: `@pantheons/testing/db`'s design (one rolled-back transaction per test, a
 * SAVEPOINT per command, real outbox, audit and parameter reads) with two additions this module needs:
 *   - commitment parameters (`C1.…`, `C4.…`, `C10.…`, `C15.…`) are 25's and fail closed in the shared reader; tests
 *     supply them through `commitments` (values from the documents' defaults or the case under test);
 *   - a DecisionRecorder stand-in that returns fresh DR ids, so the module's own rules are tested without 18's
 *     published taxonomy (18's recorder and its seeds are tested by 18; the composition root wires the real one).
 * Upstream queries of other modules are registered as fakes per test (`h.fake`), because module tests may not
 * import another module (33 §2.5 `no-module-to-module`), and `@pantheons/testing` cannot either without a
 * dependency cycle (every module already devDepends on it). A fake may restate the owner's `authorize` so the test
 * is refused exactly where the real registry would be.
 */
import { createDb, pgAuditRecorder, setLocalRoleStatement, type Db, type TransactionSql } from '@pantheons/db';
import {
  defineQuery,
  executeCommand,
  executeQuery,
  formatTypedId,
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
export const db = (): Db => (shared ??= createDb({ connection: DATABASE_URL, max: 4, applicationName: 'vetting-int-tests' }));
export async function closeDb(): Promise<void> {
  await shared?.close();
  shared = undefined;
}

export interface World {
  commitments: Record<string, number>;
  flags: Record<string, boolean>;
  decisions: RecordDecisionInput[];
}

export interface Harness {
  world: World;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  sql<T extends Record<string, unknown>>(role: DbRole | 'postgres', text: string, params?: unknown[]): Promise<T[]>;
  sqlAs<T extends Record<string, unknown>>(actor: ActorContext, text: string, params?: unknown[]): Promise<T[]>;
  environment(actor: ActorContext): Promise<CommandEnvironment>;
  /**
   * Registers a fake for another module's query (by descriptor).
   *
   * `authorize` restates the **owner's** published gate, and a fake that states one refuses exactly where the owner
   * would. Without it a fake answers every actor (`executeQuery` treats an absent `authorize` as allow-all,
   * `packages/kernel/src/query.ts:84`), so a module test can pass a call the real registry would refuse with
   * FORBIDDEN — the same false green as a call nothing registered, one layer in. Pass it for any upstream whose
   * owner gates by actor kind, and cite the owner's file:line so the restatement is checkable.
   */
  fake<D extends AnyQueryDescriptor>(
    descriptor: D,
    answer: (input: z.output<D['input']>, actor: ActorContext) => z.input<D['output']>,
    authorize?: (actor: ActorContext) => boolean,
  ): void;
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
  const world: World = { commitments: { 'C1.unpaid_step_max_seconds': 300, 'C4.response_window_days': 14, 'C10.challenge_window_days': 7, 'C15.screening_recording_retention_days': 30, ...(seed.commitments ?? {}) }, flags: seed.flags ?? {}, decisions: [] };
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
        // Every typed id in the envelope becomes a uuid, exactly as `PgOutboxWriter` does in production
        // (`modules/platform/src/infra/outbox.ts` `uuidOrNull`). `decision_record_id` belongs in that list: the
        // kernel stamps the command's last decision record onto the envelope and the recorder answers a typed
        // `dcr_…`, so leaving it out would fail `append_outbox_envelope` in tests only — a fake harder than the
        // real thing, which is as misleading as one that is easier.
        const asUuid = (v: string | null | undefined): string | null => (v === null || v === undefined ? null : toUuid(v));
        const envelope = { ...e, aggregate: { type: e.aggregate.type, id: toUuid(e.aggregate.id) }, actor: { ...e.actor, id: asUuid(e.actor.id) }, subject_practitioner_id: asUuid(e.subject_practitioner_id), decision_record_id: asUuid(e.decision_record_id), tenant_id: asUuid(e.tenant_id), causation_id: asUuid(e.causation_id) };
        const rows = await sql<{ id: string; aggregate_seq: bigint }[]>`select id, aggregate_seq from platform.append_outbox_envelope(${sql.json(envelope as never)}, ${descriptor.isUrgent})`;
        const row = rows[0];
        return row ? ok({ id: row.id, type: descriptor.type, version: descriptor.version, aggregateSeq: Number(row.aggregate_seq) }) : fail({ code: 'PLATFORM.OUTBOX_APPEND_FAILED', category: 'internal' });
      },
      decisions: {
        recordDecision: async (input) => {
          world.decisions.push(input);
          // The REAL recorder answers a typed id (`standing/src/infra/decision-recorder.ts:105` returns
          // `formatTypedId('dcr', …)`), so this fake must too. A fake that answers a bare uuid has already done
          // the conversion the production code owes: that is why these tests passed over the typed-id defects in
          // `qualifications-repo.ts` that blocked the qualification journey.
          const id = formatTypedId('dcr', crypto.randomUUID());
          return ok({ decisionRecordId: id, ref: `DR-2026-10-09-${String(world.decisions.length).padStart(6, '0')}` });
        },
      },
      audit: pgAuditRecorder,
      parameters: params,
      flags,
      // 26's ClaimIdempotencyKey/CompleteIdempotencyKey (26 §4.9 item 3): `executeCommand` claims a declared
      // `idempotencyKey` around the handler, and refuses the command when this is absent (ADR-0049).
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
        fake(descriptor, answer, authorize) {
          fakes.set(
            descriptor.name,
            defineQuery(descriptor, {
              ...(authorize ? { authorize: (actor: ActorContext) => authorize(actor) } : {}),
              handler: async (ctx, input) => ok(answer(input as never, ctx.actor)),
            }) as QueryDefinition,
          );
        },
      };
      await fn(h);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}


