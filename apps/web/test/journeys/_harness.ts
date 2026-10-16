/**
 * The L5 journey harness of `33` §7.9, for `e2e.j1_…`–`e2e.j7_…`.
 *
 * §7.9: the journey suites "run below the browser, in `apps/web/test/journeys/` (the composition root is the only
 * package allowed to load every module) on the L5 harness: commands are called as the personas, the outbox is
 * drained synchronously after each step (`drainOutbox()` runs the relay and every subscriber in-process with
 * receipts), providers are fakes with injected faults".
 *
 * So this file supplies three things and nothing else:
 *
 *  1. **The registries, from the composition root.** `queryRegistry` and `subscriptions` are imported from
 *     `src/server/composition.ts`, so a journey is composed by exactly the wiring the Worker runs. A module whose
 *     queries or subscribers that file forgets to register is a failure here, which is the point of §7.9's
 *     parenthesis.
 *  2. **An environment with an INJECTED CLOCK.** `src/server/composition.ts` builds its `CommandEnvironment` with
 *     the module-level `systemClock` and exposes no way to pass another, so `commandEnvironment` cannot be reused
 *     as-is: several journey steps are gated on an instant (`ops.ApproveCommitmentParameter` refuses an
 *     `effective_from` at or before `ctx.now`, so every parameter is proposed slightly ahead and nothing can read
 *     it until that instant passes; `record.PublishLevelCriteria` takes an `effectiveFrom`; a work session's
 *     credited seconds come from the gap between two `ctx.now` reads). This file therefore rebuilds the same
 *     environment — same parameter reader, same outbox writer, same Standing decision recorder, same flags client,
 *     same idempotency store, same audit recorder — around a `JourneyClock`. Everything else is identical, and the
 *     difference is recorded as OWED to `33`: the composition root needs a clock port for §7.9's "L5 harness" to
 *     be literally true. (`tooling/seed/src/composition.ts` has the same shape for the same reason.)
 *  3. **`drainOutbox()`**, the synchronous relay: the real `platform.deliver_event` over the real subscriber
 *     registrations, writing real `platform.consumer_receipts`, so a hand-off either happens or is visible as a
 *     `failing` receipt. Receipts are what "every hand-off fires once" is counted from (`32` §12.3).
 *
 * **A real Postgres is required** (DV4: "Real Postgres for anything that touches data"). A journey asserts journal
 * balance, receipts, pay lines and Decision Records, none of which exist without one. `DATABASE_URL` selects it;
 * when it is absent every journey suite skips with that named reason rather than passing vacuously — see
 * `describeJourney`.
 */
import { createDb, pgAuditRecorder, sqlOf, transaction, withActor, type Db } from '@pantheons/db';
import {
  executeCommand,
  instantFromEpochMs,
  systemActor,
  toEpochMs,
  uuidV7FromParts,
  type ActorContext,
  type AnyQueryDescriptor,
  type Clock,
  type CommandDefinition,
  type CommandEnvironment,
  type DbTransaction,
  type IdGenerator,
  type Instant,
  type QueryRegistry,
  type Result,
  type SchemaName,
} from '@pantheons/kernel';
import * as platform from '@pantheons/platform';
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
import * as profile from '@pantheons/profile';
import * as quality from '@pantheons/quality';
import * as record from '@pantheons/record';
import * as staffing from '@pantheons/staffing';
import * as standing from '@pantheons/standing';
import * as support from '@pantheons/support';
import * as vetting from '@pantheons/vetting';
import * as work from '@pantheons/work';
import { describe } from 'vitest';
import type { z } from 'zod';

/**
 * Printing goes to stdout rather than `console.*`: `pantheons/no-console` (33 §8.2) reserves `console` for
 * @pantheons/observability, and a test harness has no logger. What a journey reached is as much the output of
 * these suites as the pass/fail line, so every step reports.
 */
export function report(line: string): void {
  process.stdout.write(`${line}\n`);
}

// ---- Skipping honestly ----------------------------------------------------------------------------------------

/**
 * The one reason a journey suite may be skipped wholesale: there is no database to run it against.
 *
 * `main.yml`'s "Journey and hand-off suites" step runs `pnpm --filter @pantheons/web run test:journeys` with no
 * `DATABASE_URL` and its comment says the suites "need no Supabase, no browser, no seed and no secrets" — true of
 * `handoffs.test.ts`, which reads only the subscription registry, and false of `e2e.j1_…`–`e2e.j7_…`, which
 * `33` §7.9 defines as commands called as personas with the outbox drained. OWED to the founder: that step needs
 * the local Supabase (it is already started two steps earlier, for the database suite) and `DATABASE_URL`
 * exported, or these suites report nothing on every `main` build. `.github/workflows/**` is not mine to change.
 */
export const DATABASE_URL = process.env['DATABASE_URL'] ?? '';
export const NO_DATABASE_REASON =
  'DATABASE_URL is not set, so there is no Postgres to run the journey against. 33 §7.9 defines these suites as real commands called as the personas with the outbox drained, and DV4 forbids mocking anything that touches data, so they cannot run without one. OWED: main.yml\'s "Journey and hand-off suites" step must export DATABASE_URL (the local Supabase it starts for the database suite is enough).';

/** `describe` for a journey suite: present and reported even with no database, never silently absent. */
export function describeJourney(id: string, title: string, body: () => void): void {
  if (DATABASE_URL === '') {
    describe.skip(`${id} — ${title} [SKIPPED: ${NO_DATABASE_REASON}]`, body);
    return;
  }
  describe(`${id} — ${title}`, body);
}

// ---- The clock ------------------------------------------------------------------------------------------------

/**
 * The injected clock. It starts at the next whole minute from the wall clock (reference data seeded by the
 * migrations records `effective_from = now()`, so a clock in the past resolves no parameter at all) and advances
 * one second per read, so ordering is reproducible and UUIDv7s sort in creation order.
 *
 * `advance()` is what makes a journey assertable: `credited_seconds` on a pay line is the gap between two reads,
 * and a value effective "in thirty seconds" is unreadable until the clock passes it.
 *
 * It does NOT move the database's `now()`. Where a command compares an input against the DATABASE clock the
 * injected clock cannot help, and the journey says so rather than pretending (`pay.CloseCycle` is the case that
 * matters; see `j3_money_flow.test.ts`).
 */
export class JourneyClock implements Clock {
  private ms: number;

  constructor(startMs = Math.ceil(Date.now() / 60_000) * 60_000) {
    this.ms = startMs;
  }

  now(): Instant {
    this.ms += 1_000;
    return instantFromEpochMs(this.ms);
  }

  /** The current instant without advancing (for inputs that must match an instant already used). */
  peek(): Instant {
    return instantFromEpochMs(this.ms);
  }

  advance(ms: number): void {
    this.ms += ms;
  }
}

// ---- Determinism ----------------------------------------------------------------------------------------------

/** xoshiro128** over a string seed; `Math.random` is not reproducible and a persona id must be. */
class Prng {
  private s: [number, number, number, number];

  constructor(seed: string) {
    let h = 2166136261 >>> 0;
    for (const ch of seed) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 16777619) >>> 0;
    }
    const next = (): number => {
      h = (h + 0x9e3779b9) >>> 0;
      let z = h;
      z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
      z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
      return (z ^ (z >>> 15)) >>> 0;
    };
    this.s = [next() || 1, next() || 2, next() || 3, next() || 4];
  }

  u32(): number {
    const rot = (x: number, k: number): number => ((x << k) | (x >>> (32 - k))) >>> 0;
    const [s0, s1, s2, s3] = this.s;
    const result = Math.imul(rot(Math.imul(s1, 5) >>> 0, 7) >>> 0, 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    const n2 = (s2 ^ s0) >>> 0;
    const n3 = (s3 ^ s1) >>> 0;
    this.s = [(s0 ^ n3) >>> 0, (s1 ^ n2) >>> 0, (n2 ^ t) >>> 0, rot(n3, 11)];
    return result >>> 0;
  }

  bytes(n: number): Uint8Array {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) out[i] = this.u32() & 0xff;
    return out;
  }

  hex(chars: number): string {
    let out = '';
    while (out.length < chars) out += (this.u32() >>> 0).toString(16).padStart(8, '0');
    return out.slice(0, chars);
  }
}

/**
 * A stable UUIDv7-shaped id for a named thing, derived from the run seed and the name alone. Personas need one:
 * the cluster is shared and `auth.users.email` is unique, so a second run under the same seed must adopt the row
 * it wrote last time rather than collide with it.
 */
export function stableId(seed: string, name: string): string {
  return uuidV7FromParts(Date.parse('2026-01-01T00:00:00.000Z'), new Prng(`${seed}::${name}`).bytes(10));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- Modules --------------------------------------------------------------------------------------------------

/**
 * The module packages, for the command lookup only.
 *
 * Several modules (pay, quality) export only a `commands` array and not each definition, so a journey cannot
 * import `pay.ApprovePayRun` by name. The composition root exports no command lookup either (it needs none: a
 * route holds the definition it calls), so the harness builds one from the same `commands` arrays. These are the
 * SAME module instances the composition root loaded — one process, one module registry — so nothing is composed
 * twice and `queryRegistry`/`subscriptions` below still come from `src/server/composition.ts`.
 */
const MODULES = { iam, profile, work, standing, vetting, ops, labs, comms, staffing, support, record, ledger, quality, delivery, pay, content, platform };

/** A command definition looked up by name: its input type is opaque, so the caller passes a plain object. */
export type LooseCommand = CommandDefinition<string, z.ZodType, unknown>;

export interface DrainSummary {
  readonly delivered: number;
  readonly failures: readonly { readonly consumer: string; readonly eventType: string; readonly eventId: string; readonly errorCode: string }[];
}

/**
 * One `platform.consumer_receipts` row joined to its event's type. It carries an index signature because `sql()`
 * is generic over `Record<string, unknown>` (postgres.js row shape); narrowing the row type instead would mean
 * loosening the generic, which every other caller relies on.
 */
export interface Receipt {
  readonly consumer: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly status: string;
  readonly attempts: number;
  readonly lastErrorCode: string | null;
  readonly [column: string]: unknown;
}

export interface Journey {
  readonly db: Db;
  readonly seed: string;
  readonly clock: JourneyClock;
  readonly registry: QueryRegistry;
  readonly subscriptions: readonly SubscriberRegistration[];
  newId(): string;
  prngHex(chars: number): string;
  command<TIn extends z.ZodType, TOut>(definition: CommandDefinition<string, TIn, TOut>, actor: ActorContext, input: z.input<TIn>): Promise<Result<TOut>>;
  /** A command by its `<module>.<Name>` key, for modules that export only their `commands` array. */
  call(key: string, actor: ActorContext, input: unknown): Promise<Result<unknown>>;
  query<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>>;
  /** Raw SQL as the harness's own login role, for `auth.users`, staff rows and read-back assertions only. */
  sql<T extends Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>;
  systemActor(job: `${SchemaName}.${string}`, correlationId?: string): ActorContext;
  anonymous(): ActorContext;
  /** Runs the real `platform.deliver_event` for every undelivered outbox event until the outbox is quiet. */
  drainOutbox(): Promise<DrainSummary>;
  /** Every `platform.consumer_receipts` row, joined to the event type it is for. */
  receipts(): Promise<readonly Receipt[]>;
  /**
   * Receipts that are NOT `processed`: a hand-off that will retry to the dead letter (26 §4.1) and a person
   * seeing <MODULE>.INTERNAL. Read from the database rather than from a drain's return value, because a drain
   * that happened inside a helper reports its failures to that helper and not to the suite.
   */
  failingReceipts(): Promise<readonly Receipt[]>;
  close(): Promise<void>;
}

/**
 * Builds a journey runtime. `queryRegistry` and `subscriptions` come from the composition root, loaded here (all
 * seventeen modules, measured at ~13 s on a cold cache — callers give `beforeAll` a long timeout).
 */
export async function createJourney(options: { seed: string; databaseUrl?: string }): Promise<Journey> {
  const composition = (await import('../../src/server/composition')) as unknown as {
    queryRegistry: QueryRegistry;
    subscriptions: readonly SubscriberRegistration[];
  };
  const registry = composition.queryRegistry;
  const subscriptions = composition.subscriptions;
  if (subscriptions.length === 0) throw new Error('src/server/composition.ts registered no subscribers, so no hand-off can be asserted');

  const clock = new JourneyClock();
  const prng = new Prng(options.seed);
  const ids: IdGenerator = { newId: () => uuidV7FromParts(toEpochMs(clock.now()), prng.bytes(10)) as never };
  const release = 'journeys';
  const db = createDb({ connection: options.databaseUrl ?? DATABASE_URL, max: 4, applicationName: 'pantheons-journeys' });

  const commandsByKey = new Map<string, LooseCommand>();
  for (const m of Object.values(MODULES)) {
    for (const c of (((m as unknown as { commands?: readonly unknown[] }).commands ?? []) as { module: string; name: string }[])) {
      const definition = c as unknown as LooseCommand;
      commandsByKey.set(c.name, definition);
      if (!c.name.startsWith(`${c.module}.`)) commandsByKey.set(`${c.module}.${c.name}`, definition);
    }
  }

  const jobs = new Map<string, { command: { module: SchemaName; name: string } }>(
    Object.values(MODULES)
      .flatMap((m) => [...(((m as unknown as { jobs?: Iterable<{ jobName: string; command: { module: SchemaName; name: string } }> }).jobs ?? []) as Iterable<{ jobName: string; command: { module: SchemaName; name: string } }>)])
      .map((j) => [j.jobName, { command: j.command }]),
  );
  const consumerCommands = new Map(Object.entries(standing.consumerCommands).map(([consumer, c]) => [consumer, { module: c.module as SchemaName, name: c.name }]));
  const flagDefaults: Readonly<Record<string, boolean | string>> = Object.fromEntries(
    [...Object.entries(work.flags), ...Object.entries(pay.flags)].map(([k, f]) => [k, (f as { default: boolean | string }).default]),
  );
  const idempotencyStore = pgIdempotencyStore();

  function boundFor(actor: ActorContext, explicit?: { module: SchemaName; name: string }): { module: SchemaName; name: string } | undefined {
    if (explicit) return explicit;
    if (actor.kind !== 'system' || !actor.job) return undefined;
    return jobs.get(actor.job)?.command ?? consumerCommands.get(actor.job);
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
      idempotency: idempotencyStore,
    };
  }

  const journey: Journey = {
    db,
    seed: options.seed,
    clock,
    registry,
    subscriptions,
    newId: () => ids.newId() as unknown as string,
    prngHex: (chars) => prng.hex(chars),
    command: (definition, actor, input) =>
      transaction(db, actor, (tx) => executeCommand(definition, environment(tx, actor, { module: definition.module as SchemaName, name: definition.name }), input)),
    call(key, actor, input) {
      const definition = commandsByKey.get(key);
      if (!definition) {
        throw new Error(`no command "${key}" is exported by any module package (keys starting ${key.split('.')[0] ?? ''}: ${[...commandsByKey.keys()].filter((k) => k.startsWith(key.split('.')[0] ?? '')).slice(0, 8).join(', ')}…)`);
      }
      return journey.command(definition, actor, input as never);
    },
    query: (descriptor, actor, input) =>
      withActor(db, actor, async (tx) => {
        const env = environment(tx, actor);
        return env.query(descriptor, tx, input) as never;
      }),
    async sql(text, params = []) {
      return (await db.sql.begin(async (sql) => sql.unsafe(text, params as never[]))) as never;
    },
    systemActor: (job, correlationId) => systemActor(job, correlationId ?? (ids.newId() as unknown as string)),
    anonymous: () => ({ kind: 'anonymous', userId: null, correlationId: ids.newId() as unknown as string, locale: 'en', timeZone: 'UTC' }),
    async drainOutbox() {
      const failures: { consumer: string; eventType: string; eventId: string; errorCode: string }[] = [];
      let delivered = 0;
      // Up to 40 passes: a hand-off chain (iam → profile → vetting → staffing → work → pay) emits as it goes.
      for (let pass = 0; pass < 40; pass += 1) {
        const pending = await journey.sql<{ id: string }>(
          `select e.id from platform.outbox_events e
             where not exists (select 1 from platform.consumer_receipts r where r.event_id = e.id)
             order by e.occurred_at, e.aggregate_seq limit 200`,
        );
        if (pending.length === 0) break;
        let progressed = false;
        for (const row of pending) {
          const probe = journey.systemActor('platform.deliver_event');
          const event = await withActor(db, probe, (tx) => loadOutboxEvent(tx, row.id));
          if (!event) continue;
          const matching = subscriptions.filter((s) => s.descriptor.type === event.type && s.options.version === event.version);
          if (matching.length === 0) {
            await journey.sql(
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
            // (26 §4.1 step 7), which leaves a `failing` receipt so the relay does not spin on it. A journey does
            // the same and surfaces the failure: a hand-off that fails is a finding, not a retry.
            recordFailure: async (consumer, failedEvent, errorCode) => {
              const reporter = systemActor('platform.deliver_event', failedEvent.correlation_id);
              await journey.command(RecordConsumerFailure, reporter, { consumer, event: failedEvent as never, errorCode });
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
    async receipts() {
      return journey.sql<Receipt>(
        `select r.consumer, r.event_id as "eventId", e.type as "eventType", r.status, r.attempts, r.last_error_code as "lastErrorCode"
           from platform.consumer_receipts r join platform.outbox_events e on e.id = r.event_id
          order by e.occurred_at, r.consumer`,
      );
    },
    async failingReceipts() {
      return journey.sql<Receipt>(
        `select r.consumer, r.event_id as "eventId", e.type as "eventType", r.status, r.attempts, r.last_error_code as "lastErrorCode"
           from platform.consumer_receipts r join platform.outbox_events e on e.id = r.event_id
          where r.status <> 'processed' order by e.occurred_at, r.consumer`,
      );
    },
    async close() {
      await db.close();
    },
  };
  return journey;
}

// ---- Step bookkeeping -----------------------------------------------------------------------------------------

/**
 * One journey step: the per-step facts of `32` §12.3 are asserted *per step*, so a step is the unit the harness
 * counts over. `Steps` records what each step produced — Decision Records written, receipts written, journal
 * balance — and the suites assert over that record rather than over a command's return value.
 */
export interface StepFacts {
  readonly name: string;
  /** `standing.decision_records` rows added by this step (`32` §12.3 "DR count per step"). */
  readonly decisionRecords: number;
  /** Consumer receipts added by this step, by `<consumer>|<event type>`. */
  readonly receipts: ReadonlyMap<string, number>;
  /** Outbox events added by this step, by type. */
  readonly events: ReadonlyMap<string, number>;
  /** Sum of `pay.journal_postings` debits minus credits over the whole journal after the step (`32` §12.3). */
  readonly journalImbalanceMinor: string;
  /** Journal postings after the step, so a step that posted nothing is distinguishable from a balanced one. */
  readonly journalLines: number;
  readonly relayFailures: readonly string[];
}

export class Steps {
  private readonly facts: StepFacts[] = [];

  constructor(private readonly j: Journey) {}

  /**
   * Runs `body`, drains the outbox, and records the step's facts. The outbox is drained AFTER the body, which is
   * §7.9's "the outbox is drained synchronously after each step".
   */
  async step(name: string, body: () => Promise<void>): Promise<StepFacts> {
    const before = await this.snapshot();
    await body();
    const drain = await this.j.drainOutbox();
    const after = await this.snapshot();
    const facts: StepFacts = {
      name,
      decisionRecords: after.decisionRecords - before.decisionRecords,
      receipts: diff(before.receipts, after.receipts),
      events: diff(before.events, after.events),
      journalImbalanceMinor: after.imbalance,
      journalLines: after.journalLines,
      relayFailures: drain.failures.map((f) => `${f.consumer} on ${f.eventType} → ${f.errorCode}`),
    };
    this.facts.push(facts);
    report(
      `    · ${name}: +${facts.decisionRecords} DR, ${[...facts.events.entries()].reduce((n, [, c]) => n + c, 0)} events, ` +
        `${[...facts.receipts.entries()].reduce((n, [, c]) => n + c, 0)} receipts, journal ${facts.journalLines} lines imbalance ${facts.journalImbalanceMinor}` +
        (facts.relayFailures.length ? `\n      relay failures: ${facts.relayFailures.join('; ')}` : ''),
    );
    return facts;
  }

  all(): readonly StepFacts[] {
    return this.facts;
  }

  of(name: string): StepFacts {
    const found = this.facts.find((f) => f.name === name);
    if (!found) throw new Error(`no journey step named "${name}" ran (steps: ${this.facts.map((f) => f.name).join(', ')})`);
    return found;
  }

  /** How many receipts a consumer wrote for an event type across the whole journey. */
  receiptsFor(consumerPrefix: string, eventType: string): number {
    let n = 0;
    for (const f of this.facts) {
      for (const [key, count] of f.receipts) {
        const [consumer, type] = key.split('|');
        if (type === eventType && (consumer ?? '').startsWith(consumerPrefix)) n += count;
      }
    }
    return n;
  }

  /** Every consumer that wrote a receipt for an event type across the whole journey. */
  consumersFor(eventType: string): readonly string[] {
    const out = new Set<string>();
    for (const f of this.facts) {
      for (const key of f.receipts.keys()) {
        const [consumer, type] = key.split('|');
        if (type === eventType && consumer !== undefined) out.add(consumer);
      }
    }
    return [...out].sort();
  }

  /** How many events of a type this journey emitted. */
  eventsFor(eventType: string): number {
    let n = 0;
    for (const f of this.facts) n += f.events.get(eventType) ?? 0;
    return n;
  }

  private async snapshot(): Promise<{
    decisionRecords: number;
    receipts: Map<string, number>;
    events: Map<string, number>;
    imbalance: string;
    journalLines: number;
  }> {
    const [drs] = await this.j.sql<{ n: string }>(`select count(*)::text as n from standing.decision_records`);
    const receipts = await this.j.sql<{ k: string; n: string }>(
      `select r.consumer || '|' || e.type as k, count(*)::text as n
         from platform.consumer_receipts r join platform.outbox_events e on e.id = r.event_id
        group by 1`,
    );
    const events = await this.j.sql<{ k: string; n: string }>(`select type as k, count(*)::text as n from platform.outbox_events group by 1`);
    // `32` §12.3 "journal balanced after each step": summed over every posting in `pay.journal_postings`, which
    // is where `post_journal_entry` writes the two sides (M1, `17` §2.2.7), not a command's return value.
    const [balance] = await this.j.sql<{ imbalance: string; lines: string }>(
      `select coalesce(sum(case when direction = 'debit' then amount_minor else -amount_minor end), 0)::text as imbalance,
              count(*)::text as lines
         from pay.journal_postings`,
    );
    return {
      decisionRecords: Number(drs?.n ?? '0'),
      receipts: new Map(receipts.map((r) => [r.k, Number(r.n)])),
      events: new Map(events.map((r) => [r.k, Number(r.n)])),
      imbalance: balance?.imbalance ?? '0',
      journalLines: Number(balance?.lines ?? '0'),
    };
  }
}

function diff(before: Map<string, number>, after: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [k, n] of after) {
    const delta = n - (before.get(k) ?? 0);
    if (delta !== 0) out.set(k, delta);
  }
  return out;
}

/** Unwraps a Result, throwing with the module's own code and details — never a bare "undefined". */
export function must<T>(label: string, result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`${label} → ${result.error.code}${result.error.details ? ` ${JSON.stringify(result.error.details)}` : ''}`);
  }
  return result.value;
}

/** The error of a refused Result, as `CODE {details}`; throws if it was accepted. */
export function refusal(label: string, result: Result<unknown>): string {
  if (result.ok) throw new Error(`${label} was ACCEPTED, and this journey asserts it is refused`);
  return `${result.error.code}${result.error.details ? ` ${JSON.stringify(result.error.details)}` : ''}`;
}

export { sqlOf };
