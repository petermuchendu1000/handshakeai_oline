/**
 * The seeder's composition root. Same shape as `apps/web/src/server/composition.ts` (33 §2.2) but without the
 * `server-only` guard and with the seeder's injected clock and deterministic ids: ONE QueryRegistry holding
 * every module's queries, the real Standing decision recorder, the real Platform outbox writer and parameter
 * reader, and the real subscriber list, so a seeded world is produced by exactly the code production runs.
 *
 * It also carries the outbox relay (`drainOutbox`): `platform.deliver_event` is a job in production, driven by
 * the queue; here the seeder drives it in-process with the real `deliverEvent` and the real subscriber
 * registrations, so hand-offs between modules genuinely happen.
 *
 * Run with `--conditions=react-server` so the module index files' `import 'server-only'` resolves to the empty
 * stub (`pnpm seed` does this).
 */
import { createDb, pgAuditRecorder, sqlOf, transaction, withActor, type Db } from '@pantheons/db';
import {
  executeCommand,
  QueryRegistry,
  systemActor,
  type ActorContext,
  type AnyQueryDescriptor,
  type CommandDefinition,
  type CommandEnvironment,
  type DbTransaction,
  type QueryDefinition,
  type IdGenerator,
  type Result,
  type SchemaName,
} from '@pantheons/kernel';
import {
  createEmit,
  deliverEvent,
  loadOutboxEvent,
  PgFlagsClient,
  PgOutboxWriter,
  PgParameterReader,
  pgIdempotencyStore,
  RecordConsumerFailure,
  type SubscriberRegistration,
} from '@pantheons/platform';
import * as comms from '@pantheons/comms';
import * as content from '@pantheons/content';
import * as delivery from '@pantheons/delivery';
import * as iam from '@pantheons/iam';
import * as labs from '@pantheons/labs';
import * as ledger from '@pantheons/ledger';
import * as ops from '@pantheons/ops';
import * as pay from '@pantheons/pay';
import * as platform from '@pantheons/platform';
import * as profile from '@pantheons/profile';
import * as quality from '@pantheons/quality';
import * as record from '@pantheons/record';
import * as staffing from '@pantheons/staffing';
import * as standing from '@pantheons/standing';
import * as support from '@pantheons/support';
import * as vetting from '@pantheons/vetting';
import * as work from '@pantheons/work';
import type { z } from 'zod';
import { SeedClock, SeededPrng, seedIds } from './determinism';

export const LOCAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

/** Every module the seeder may call, in the order the composition root lists them. */
/**
 * Every module whose commands, queries and subscribers the seeder may drive.
 *
 * `platform` was missing, all sixteen others were here and the seventeenth was not, because this file imports
 * `@pantheons/platform` for its INFRASTRUCTURE (the outbox writer, the parameter reader, `deliverEvent`) and
 * nobody noticed it was absent as a module. The effect: **no seed profile could drive a single platform command**
 * (`SweepClocks`, `DeclareIncident`, `ScheduleMaintenanceWindow`, `MarkConsumerDead`, `ExecuteRetention` …), and
 * none of 26's queries was in the seeder's query registry, so a module reading one through the seeder would get
 * `QUERY_NOT_REGISTERED` rather than an answer. Found while building `preview`'s §3.5 Platform area, whose four
 * fixtures are all platform commands.
 */
const MODULES = { iam, profile, work, standing, vetting, ops, labs, comms, staffing, support, record, ledger, quality, delivery, pay, content, platform };

/** A job declaration as the seeder needs it (every module's `jobs.ts` shape). */
export interface SeedJob {
  readonly jobName: string;
  readonly command: { readonly module: SchemaName; readonly name: string };
  readonly input: (c: { runId: string; payload: Record<string, unknown> }) => unknown;
}

/** A command definition looked up by name: its input type is opaque, so the caller passes a plain object. */
export type LooseCommand = CommandDefinition<string, z.ZodType, unknown>;

export interface SeedRuntime {
  readonly db: Db;
  /** The run seed, for `stableId` (ids that must survive a partial wipe). */
  readonly seed: string;
  readonly clock: SeedClock;
  readonly prng: SeededPrng;
  readonly newId: () => string;
  readonly registry: QueryRegistry;
  readonly subscriptions: readonly SubscriberRegistration[];
  readonly jobs: ReadonlyMap<string, SeedJob>;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  /**
   * Raw SQL as the seeder's own login role, never with `SET ROLE`, which only `@pantheons/db`'s
   * `withActor`/`asWriter` may issue (30 §4.5, ADR-0016). Used only for rows no Pantheons command owns
   * (`auth.users`, `iam.staff_members` and grants, `iam.lab_memberships`, reference rows a migration owns) and
   * for read-back assertions.
   */
  sql<T extends Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>;
  /** Raw SQL inside `withActor`, i.e. as a real actor with its claims and base role (RLS applies). */
  sqlAs<T extends Record<string, unknown>>(actor: ActorContext, text: string, params?: readonly unknown[]): Promise<T[]>;
  /**
   * A command by its `<module>.<Name>` key. Several modules (pay, quality) export only their `commands` array,
   * not each definition, so the seeder looks commands up by name instead of importing them one by one.
   */
  lookup(key: string): LooseCommand;
  /** The actor a seeded job or consumer runs as. */
  systemActor(job: `${SchemaName}.${string}`, correlationId: string): ActorContext;
  /** Runs the real `platform.deliver_event` for every undelivered outbox event until the outbox is quiet. */
  drainOutbox(): Promise<DrainSummary>;
  close(): Promise<void>;
}

export interface DrainSummary {
  readonly delivered: number;
  readonly failures: { readonly consumer: string; readonly eventType: string; readonly eventId: string; readonly errorCode: string }[];
}

export function createRuntime(options: { seed: string; startAt: string; databaseUrl?: string; release?: string }): SeedRuntime {
  const clock = new SeedClock(options.startAt);
  const prng = new SeededPrng(options.seed);
  const { newId } = seedIds(clock, prng);
  const ids: IdGenerator = { newId: () => newId() as never };
  const release = options.release ?? 'seed';
  const db = createDb({ connection: options.databaseUrl ?? process.env['DATABASE_URL'] ?? LOCAL_DATABASE_URL, max: 4, applicationName: 'pantheons-seed' });

  const registry = new QueryRegistry();
  for (const m of Object.values(MODULES)) for (const definition of ((m as unknown as { queries?: readonly QueryDefinition[] }).queries ?? [])) registry.register(definition);
  // staffing.GetWaitlistContact needs the waitlist token port (14 §5.2); the seeder never reads it, but the
  // registry must be complete or an unrelated query call fails with QUERY_NOT_REGISTERED.
  registry.register(staffing.makeGetWaitlistContact(() => new staffing.HmacWaitlistTokens(new staffing.HmacKeyedHasher('seed-only-staffing-waitlist-pepper-min-32-chars'))));

  const commandsByKey = new Map<string, LooseCommand>();
  for (const m of Object.values(MODULES)) {
    for (const c of (((m as unknown as { commands?: readonly unknown[] }).commands ?? []) as { module: string; name: string }[])) {
      // `name` already carries the module prefix for some modules (`pay.AccrueWorkTime`) and not others, so
      // both spellings are registered and the seeder can ask for either.
      const definition = c as unknown as LooseCommand;
      commandsByKey.set(c.name, definition);
      if (!c.name.startsWith(`${c.module}.`)) commandsByKey.set(`${c.module}.${c.name}`, definition);
    }
  }

  const subscriptions: readonly SubscriberRegistration[] = Object.values(MODULES).flatMap((m) => ((m as unknown as { subscribers?: readonly unknown[] }).subscribers ?? []) as SubscriberRegistration[]);
  const jobs: ReadonlyMap<string, SeedJob> = new Map(Object.values(MODULES).flatMap((m) => [...(((m as unknown as { jobs?: Iterable<SeedJob> }).jobs ?? []) as Iterable<SeedJob>)]).map((j) => [j.jobName, j]));
  const consumerCommands = new Map(Object.entries(standing.consumerCommands).map(([consumer, c]) => [consumer, { module: c.module as SchemaName, name: c.name }]));
  const flagDefaults: Readonly<Record<string, boolean | string>> = Object.fromEntries(Object.entries(work.flags).map(([k, f]) => [k, (f as { default: boolean | string }).default]));
  /** Stateless, so one instance serves every transaction (26 §4.9 item 3). */
  const idempotencyStore = pgIdempotencyStore();

  function boundFor(actor: ActorContext, explicit?: { module: SchemaName; name: string }): { module: SchemaName; name: string } | undefined {
    if (explicit) return explicit;
    if (actor.kind !== 'system' || !actor.job) return undefined;
    const declared = jobs.get(actor.job);
    if (declared) return { module: declared.command.module, name: declared.command.name };
    return consumerCommands.get(actor.job);
  }

  function environment(tx: DbTransaction, actor: ActorContext, bound?: { module: SchemaName; name: string }): CommandEnvironment {
    const parameters = new PgParameterReader(() => tx);
    const b = boundFor(actor, bound);
    const decisions = standing.createDecisionRecorder({
      tx,
      actor,
      ids,
      now: () => clock.now(),
      parameters,
      release,
      ...(b ? { bound: { module: b.module, command: b.name } } : {}),
    });
    const flags = new PgFlagsClient(() => tx, actor, 'local', flagDefaults);
    return {
      actor,
      tx,
      clock,
      query: registry.caller({ actor, now: clock.now(), clock, getParameter: (k, at) => parameters.getParameter(k, at), flags }),
      emit: createEmit({ actor, clock, ids, release, outbox: new PgOutboxWriter(() => tx) }),
      decisions,
      audit: pgAuditRecorder,
      parameters,
      flags,
      // 26's ClaimIdempotencyKey/CompleteIdempotencyKey (26 §4.9 item 3): `executeCommand` claims a declared
      // `idempotencyKey` around the handler, and refuses the command when this is absent (ADR-0042). The
      // seeder drives real commands with real keys, so it needs the real store, not a stub.
      idempotency: idempotencyStore,
    };
  }

  const runtime: SeedRuntime = {
    db,
    seed: options.seed,
    clock,
    prng,
    newId,
    registry,
    subscriptions,
    jobs,
    command: (definition, actor, input) =>
      transaction(db, actor, (tx) => executeCommand(definition, environment(tx, actor, { module: definition.module as SchemaName, name: definition.name }), input)),
    query: (descriptor, actor, input) =>
      withActor(db, actor, async (tx) => {
        const env = environment(tx, actor);
        return env.query(descriptor, tx, input) as never;
      }),
    async sql(text, params = []) {
      return (await db.sql.begin(async (sql) => sql.unsafe(text, params as never[]))) as never;
    },
    async sqlAs(actor, text, params = []) {
      return withActor(db, actor, async (tx) => (await sqlOf(tx).unsafe(text, params as never[])) as never);
    },
    lookup(key) {
      const definition = commandsByKey.get(key);
      if (!definition) throw new Error(`no command "${key}" is registered with the seeder (keys: ${[...commandsByKey.keys()].filter((k) => k.startsWith(key.split('.')[0] ?? '')).slice(0, 8).join(', ')}…)`);
      return definition;
    },
    systemActor: (job, correlationId) => systemActor(job, correlationId),
    async drainOutbox() {
      const failures: DrainSummary['failures'] = [];
      let delivered = 0;
      // Up to 40 passes: a hand-off chain (iam → profile → vetting → staffing → work → pay) emits as it goes.
      for (let pass = 0; pass < 40; pass += 1) {
        const pending = await runtime.sql<{ id: string; type: string }>(
          `select e.id, e.type from platform.outbox_events e
             where not exists (select 1 from platform.consumer_receipts r where r.event_id = e.id)
             order by e.occurred_at, e.aggregate_seq limit 200`,
        );
        if (pending.length === 0) break;
        let progressed = false;
        for (const row of pending) {
          const probe = systemActor('platform.deliver_event', runtime.newId());
          const event = await withActor(db, probe, (tx) => loadOutboxEvent(tx, row.id));
          if (!event) continue;
          const matching = subscriptions.filter((s) => s.descriptor.type === event.type && s.options.version === event.version);
          if (matching.length === 0) {
            // No subscriber: record a receipt so the relay does not look at it again.
            await runtime.sql(
              `insert into platform.consumer_receipts (consumer, event_id, source, aggregate_type, aggregate_id, aggregate_seq, status, processed_at)
                 values ('platform.no_subscriber', $1, 'outbox', $2, $3, $4, 'processed', now())
                 on conflict (consumer, event_id) do nothing`,
              [event.id, event.aggregate.type, event.aggregate.id, event.aggregate.seq],
            );
            progressed = true;
            continue;
          }
          const outcomes = await deliverEvent(event, subscriptions, {
            runAsConsumer: (consumer, _e, fn) => {
              const consumerActor = systemActor(consumer as `${SchemaName}.${string}`, event.correlation_id);
              return transaction(db, consumerActor, (tx) => fn(environment(tx, consumerActor)));
            },
            // Production records the failure through `platform.RecordConsumerFailure` in its own transaction
            // (26 §4.1 step 7); the seeder does the same, so a failing consumer leaves a `failing` receipt and
            // the relay does not spin on it. The failure is surfaced in the step report as a real defect.
            recordFailure: async (consumer, failedEvent, errorCode) => {
              const reporter = systemActor('platform.deliver_event', failedEvent.correlation_id);
              await runtime.command(RecordConsumerFailure, reporter, { consumer, event: failedEvent as never, errorCode });
              failures.push({ consumer, eventType: failedEvent.type, eventId: failedEvent.id, errorCode });
            },
          });
          for (const outcome of Object.values(outcomes)) if (outcome !== 'failed') delivered += 1;
          progressed = true;
        }
        if (!progressed) break;
      }
      return { delivered, failures };
    },
    async close() {
      await db.close();
    },
  };
  return runtime;
}

/** The actor a seeded job runs as. */
export const jobActor = (job: `${SchemaName}.${string}`, correlationId: string): ActorContext => systemActor(job, correlationId);

export { sqlOf };
