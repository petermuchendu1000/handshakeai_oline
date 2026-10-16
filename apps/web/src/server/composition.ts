/**
 * Composition root (33 §2.2, §2.4 step 3): the ONLY place that imports module packages and wires them together.
 *
 *   - every module's query implementations go into one QueryRegistry, so modules call each other's queries by
 *     descriptor (ctx.query) without importing each other;
 *   - `runCommand` / `runQuery` open one `db.withActor` transaction per call and build the CommandEnvironment
 *     (clock, ids, emit → platform outbox, parameters, flags, decisions, query caller);
 *   - subscribers and jobs are collected for `/api/jobs/*`.
 *
 * Adding a module: import its `queries`, `subscribers` and `jobs` below and append them. Nothing else changes.
 */
import 'server-only';
import { systemClock, webCryptoIds } from '@pantheons/adapters';
import { pgAuditRecorder, transaction, withActor } from '@pantheons/db';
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
import {
  executeCommand,
  QueryRegistry,
  HTTP_STATUS,
  type ActorContext,
  type AnyQueryDescriptor,
  type AppError,
  type CommandDefinition,
  type CommandEnvironment,
  type DbTransaction,
  type Result,
  type SchemaName,
} from '@pantheons/kernel';
import { createEmit, PgFlagsClient, PgOutboxWriter, PgParameterReader, pgIdempotencyStore, recordErrorReference, jobs as platformJobs, queries as platformQueries, subscribers as platformSubscribers, type SubscriberRegistration } from '@pantheons/platform';
import type { z } from 'zod';
import { configureContentPorts } from './content-runtime';
import { getDb } from './db';
import { getServerEnv } from './env';

// ---- Staffing waitlist tokens ---------------------------------------------------------------------------------

let staffingTokensInstance: staffing.WaitlistTokens | undefined;
/**
 * The confirm/unsubscribe token signer `staffing.GetWaitlistContact` needs (14 §5.2), built lazily from
 * `STAFFING_HASH_PEPPER` (a dev-only pepper when absent, so the M-19 waitlist renders locally; a real deploy sets it).
 */
function staffingWaitlistTokens(): staffing.WaitlistTokens {
  if (!staffingTokensInstance) {
    const pepper = getServerEnv().STAFFING_HASH_PEPPER ?? 'dev-only-staffing-waitlist-pepper-min-32-characters';
    staffingTokensInstance = new staffing.HmacWaitlistTokens(new staffing.HmacKeyedHasher(pepper));
  }
  return staffingTokensInstance;
}

// ---- Registries -----------------------------------------------------------------------------------------------

export const queryRegistry = new QueryRegistry();
for (const definition of iam.queries) queryRegistry.register(definition);
for (const definition of profile.queries) queryRegistry.register(definition);
for (const definition of work.queries) queryRegistry.register(definition);
for (const definition of standing.queries) queryRegistry.register(definition);
for (const definition of vetting.queries) queryRegistry.register(definition);
for (const definition of ops.queries) queryRegistry.register(definition);
for (const definition of labs.queries) queryRegistry.register(definition);
for (const definition of comms.queries) queryRegistry.register(definition);
for (const definition of staffing.queries) queryRegistry.register(definition);
// staffing.GetWaitlistContact needs the waitlist token port; the composition root supplies it lazily (14 §5.2).
queryRegistry.register(staffing.makeGetWaitlistContact(staffingWaitlistTokens));
for (const definition of support.queries) queryRegistry.register(definition);
for (const definition of record.queries) queryRegistry.register(definition);
for (const definition of ledger.queries) queryRegistry.register(definition);
for (const definition of quality.queries) queryRegistry.register(definition);
for (const definition of delivery.queries) queryRegistry.register(definition);
for (const definition of pay.queries) queryRegistry.register(definition);
for (const definition of content.queries) queryRegistry.register(definition);
for (const definition of platformQueries) queryRegistry.register(definition);

// 23 holds its ports in a module-level holder rather than on the CommandEnvironment, so they are configured here,
// at composition load, before any content query or command can run (content-runtime.ts; every port fails closed).
configureContentPorts();

export const subscriptions: readonly SubscriberRegistration[] = [
  ...(iam.subscribers as unknown as SubscriberRegistration[]),
  ...(profile.subscribers as unknown as SubscriberRegistration[]),
  ...(work.subscribers as unknown as SubscriberRegistration[]),
  ...(standing.subscribers as unknown as SubscriberRegistration[]),
  ...(vetting.subscribers as unknown as SubscriberRegistration[]),
  ...(ops.subscribers as unknown as SubscriberRegistration[]),
  ...(labs.subscribers as unknown as SubscriberRegistration[]),
  ...(comms.subscribers as unknown as SubscriberRegistration[]),
  ...(staffing.subscribers as unknown as SubscriberRegistration[]),
  ...(support.subscribers as unknown as SubscriberRegistration[]),
  ...(record.subscribers as unknown as SubscriberRegistration[]),
  ...(ledger.subscribers as unknown as SubscriberRegistration[]),
  ...(quality.subscribers as unknown as SubscriberRegistration[]),
  ...(delivery.subscribers as unknown as SubscriberRegistration[]),
  ...(pay.subscribers as unknown as SubscriberRegistration[]),
  ...(content.subscribers as unknown as SubscriberRegistration[]),
  ...(platformSubscribers as unknown as SubscriberRegistration[]),
];

/**
 * Job name → declaration (module `jobs.ts`). 26's own twelve dispatcher jobs belong here too: the jobs route
 * special-cases only `platform.deliver_event`, so until they were added every one of them — including the
 * commitment-critical `platform.sweep_clocks`, `platform.check_critical_schedules` and
 * `platform.execute_retention` — answered PLATFORM.NOT_FOUND at `POST /api/jobs/<job>` instead of running.
 * (26's queries and subscribers are still not registered; reported separately, module 26 is in flight.)
 */
export const jobs: ReadonlyMap<string, iam.JobDeclaration> = new Map([...iam.jobs, ...profile.jobs, ...work.jobs, ...standing.jobs, ...vetting.jobs, ...ops.jobs, ...labs.jobs, ...comms.jobs, ...staffing.jobs, ...support.jobs, ...record.jobs, ...ledger.jobs, ...quality.jobs, ...delivery.jobs, ...pay.jobs, ...content.jobs, ...platformJobs].map((j) => [j.jobName, j]));

/**
 * Declared flag defaults (modules' `flags.ts`), used when a flag has no row (ADR-0029, fail closed to the
 * declaration). Every module that declares flags belongs here: 17 and 25 are the only two with a `flags.ts`
 * today (checked again when 23 was wired: it declares none), and a module left out would silently fall back to
 * `false`/absent instead of its declared safe state.
 */
const flagDefaults: Readonly<Record<string, boolean | string>> = Object.fromEntries(
  [...Object.entries(work.flags), ...Object.entries(pay.flags)].map(([k, f]) => [k, f.default]),
);

/** 26's idempotency claim/complete pair; stateless, so one instance serves every transaction (26 §4.9 item 3). */
const idempotencyStore = pgIdempotencyStore();

// ---- Analytics subject hash ----------------------------------------------------------------------------------

let analyticsHmacKey: Promise<CryptoKey> | undefined;

/**
 * `distinct_sha256 = HMAC(ANALYTICS_ID_PEPPER, user_id)` (26 §4.11 item 5, §2043; 34 §4.4 item 4; ADR-0008), the
 * only identifier analytics ever carries. A command may not compute it, because the pepper is a secret the
 * runtime holds, so `platform.on_account_deletion_completed` asks the environment for this port and refuses with
 * `PLATFORM.DEPENDENCY_UNAVAILABLE` when it is absent — which is correct and must stay correct: the subscriber
 * retries, so the erasure is deferred and never silently skipped (C15). Returning `undefined` without the pepper
 * is therefore the fail-closed path, not a gap; a guessed key would write a hash that matches no analytics
 * subject and report the erasure as done.
 *
 * Construction, defined once here because nothing else in the system produces one yet: raw HMAC-SHA-256 of the
 * user id under the pepper, lower-case hex — exactly what 34 and 26 state, and deliberately NOT 10's keyed hash
 * of `<kind>:<value>` (R-070), whose domain separation would make a different digest.
 */
function analyticsSubjectHash(): ((userId: string) => Promise<string>) | undefined {
  const pepper = getServerEnv().ANALYTICS_ID_PEPPER;
  if (!pepper) return undefined;
  return async (userId: string): Promise<string> => {
    analyticsHmacKey ??= crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', await analyticsHmacKey, new TextEncoder().encode(userId));
    return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  };
}

// ---- Kernel services ----------------------------------------------------------------------------------------

export const clock = systemClock;
export const ids = webCryptoIds;

/** The command an environment is built for: the Decision Record's `producer_module` and `command_name` (18 §2.2). */
export interface BoundCommand {
  readonly module: SchemaName;
  readonly name: string;
}

/**
 * Consumer → the command its handler runs, for modules that declare it (Standing's `consumerCommands`): the
 * subscriber environment is built before the handler names its command.
 */
const consumerCommands: ReadonlyMap<string, BoundCommand> = new Map(Object.entries(standing.consumerCommands).map(([consumer, c]) => [consumer, { module: c.module, name: c.name }]));

/**
 * The command a system actor runs when its job is a declared job or a consumer that declared its command (the jobs
 * route builds the environment before it names the command). Other subscribers are not bound: their consequential
 * commands record DRs once the kernel passes the running command to `DecisionRecorder.recordDecision` (reported to
 * the kernel owner); until then `STANDING.KERNEL_COMMAND_UNBOUND` fails them closed.
 */
function jobCommandOf(actor: ActorContext): BoundCommand | undefined {
  if (actor.kind !== 'system' || !actor.job) return undefined;
  const declared = jobs.get(actor.job);
  if (declared) return { module: declared.command.module, name: declared.command.name };
  return consumerCommands.get(actor.job);
}

function release(): string {
  return getServerEnv().RELEASE_SHA;
}

/** The environment a command or subscriber runs with, bound to one transaction (and to the command, when known). */
export function commandEnvironment(tx: DbTransaction, actor: ActorContext, command?: BoundCommand): CommandEnvironment {
  const parameters = new PgParameterReader(() => tx);
  const bound = command ?? jobCommandOf(actor);
  // 18's kernel RecordDecision in this transaction (37 §5): consequential commands record their DR here.
  const decisions = standing.createDecisionRecorder({
    tx,
    actor,
    ids,
    now: () => clock.now(),
    parameters,
    release: release(),
    ...(bound ? { bound: { module: bound.module, command: bound.name } } : {}),
  });
  const flags = new PgFlagsClient(() => tx, actor, getServerEnv().ENVIRONMENT, flagDefaults);
  const environment: CommandEnvironment = {
    actor,
    tx,
    clock,
    query: queryRegistry.caller({ actor, now: clock.now(), clock, getParameter: (k, at) => parameters.getParameter(k, at), flags }),
    emit: createEmit({ actor, clock, ids, release: release(), outbox: new PgOutboxWriter(() => tx) }),
    decisions,
    audit: pgAuditRecorder,
    parameters,
    flags,
    // 26's ClaimIdempotencyKey/CompleteIdempotencyKey (26 §4.9 item 3): the kernel claims a declared
    // `idempotencyKey` around the handler, so retry safety no longer depends on each handler remembering
    // (ADR-0042).
    idempotency: idempotencyStore,
  };
  // 26's analytics erasure port, when the pepper is configured. The kernel's `CommandEnvironment` has no slot for
  // it yet, so it is attached structurally, which is how 26's subscriber reads it (reported to the kernel owner).
  const subjectHash = analyticsSubjectHash();
  if (subjectHash === undefined) return environment;
  const withAnalytics: CommandEnvironment & { analyticsSubjectHash: (userId: string) => Promise<string> } = {
    ...environment,
    analyticsSubjectHash: subjectHash,
  };
  return withAnalytics;
}

/** One command, one transaction: an error result rolls back state, outbox rows and DR together (PLT-1). */
export function runCommand<TIn extends z.ZodType, TOut>(
  definition: CommandDefinition<string, TIn, TOut>,
  actor: ActorContext,
  input: z.input<TIn>,
): Promise<Result<TOut>> {
  return transaction(getDb(), actor, (tx) => executeCommand(definition, commandEnvironment(tx, actor, { module: definition.module, name: definition.name }), input));
}

/** One query in a read transaction as the actor (RLS applies). */
export function runQuery<D extends AnyQueryDescriptor>(descriptor: D, actor: ActorContext, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>> {
  return withActor(getDb(), actor, async (tx) => {
    const env = commandEnvironment(tx, actor);
    return env.query(descriptor, tx, input);
  });
}

/**
 * RecordErrorReference (26 §4.9 item 4) for `internal` and `dependency` errors, in its own short transaction as
 * the anonymous request role (never inside the failed one). Falls back to the AppError's own reference if even
 * that insert fails (database down), so the page can always show a code.
 */
export async function errorReference(error: AppError, correlationId: string, pageId: string): Promise<string> {
  if (error.category !== 'internal' && error.category !== 'dependency') return error.refCode;
  try {
    const anonymous: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
    return await withActor(getDb(), anonymous, (tx) =>
      recordErrorReference(tx, { correlationId, errorCode: error.code, httpStatus: HTTP_STATUS[error.category], pageId }),
    );
  } catch {
    return error.refCode;
  }
}

/** A resolved operational parameter for page copy that states it (00 §12.3), read as the anonymous role. */
export async function parameterNumber(key: string, correlationId: string): Promise<number | null> {
  const anonymous: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
  return withActor(getDb(), anonymous, async (tx) => {
    const resolved = await new PgParameterReader(() => tx).getParameter<unknown>(key, clock.now());
    return resolved.ok && typeof resolved.value.value === 'number' ? resolved.value.value : null;
  });
}

/**
 * 18's kernel AttachEvidence in the caller's transaction (18 §5.1), for flows and route handlers that turn a clean
 * upload into an evidence item before or inside a command. Runs as `writer_<module>` of the calling module.
 */
export function evidenceAttacher(tx: DbTransaction, actor: ActorContext, module: SchemaName): standing.EvidenceAttacher {
  return standing.createEvidenceAttacher({ tx, actor, module });
}
