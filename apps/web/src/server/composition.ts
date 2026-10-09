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
import { systemClock, webCryptoIds } from './runtime-adapters';
import { pgAuditRecorder, transaction, withActor } from '@pantheons/db';
import * as iam from '@pantheons/iam';
import {
  executeCommand,
  fail,
  QueryRegistry,
  HTTP_STATUS,
  type ActorContext,
  type AnyQueryDescriptor,
  type AppError,
  type CommandDefinition,
  type CommandEnvironment,
  type DbTransaction,
  type DecisionRecorder,
  type Result,
} from '@pantheons/kernel';
import { createEmit, PgFlagsClient, PgOutboxWriter, PgParameterReader, recordErrorReference, type SubscriberRegistration } from '@pantheons/platform';
import type { z } from 'zod';
import { getDb } from './db';
import { getServerEnv } from './env';

// ---- Registries -----------------------------------------------------------------------------------------------

export const queryRegistry = new QueryRegistry();
for (const definition of iam.queries) queryRegistry.register(definition);

export const subscriptions: readonly SubscriberRegistration[] = [...(iam.subscribers as unknown as SubscriberRegistration[])];

/** Job name → declaration (module `jobs.ts`); Platform's own jobs are handled by the jobs route itself. */
export const jobs: ReadonlyMap<string, iam.JobDeclaration> = new Map(iam.jobs.map((j) => [j.jobName, j]));

// ---- Kernel services ----------------------------------------------------------------------------------------

export const clock = systemClock;
export const ids = webCryptoIds;

/**
 * 18's RecordDecision is wired here when @pantheons/standing exports its recorder. Until then a consequential
 * command fails closed (no state change without its Decision Record, 00 §12.1).
 */
const decisions: DecisionRecorder = {
  recordDecision: async () => fail({ code: 'STANDING.KERNEL_NOT_WIRED', category: 'internal' }),
};

function release(): string {
  return getServerEnv().RELEASE_SHA;
}

/** The environment a command or subscriber runs with, bound to one transaction. */
export function commandEnvironment(tx: DbTransaction, actor: ActorContext): CommandEnvironment {
  const parameters = new PgParameterReader(() => tx);
  const flags = new PgFlagsClient(() => tx, actor, getServerEnv().ENVIRONMENT);
  return {
    actor,
    tx,
    clock,
    query: queryRegistry.caller({ actor, now: clock.now(), clock, getParameter: (k, at) => parameters.getParameter(k, at), flags }),
    emit: createEmit({ actor, clock, ids, release: release(), outbox: new PgOutboxWriter(() => tx) }),
    decisions,
    audit: pgAuditRecorder,
    parameters,
    flags,
  };
}

/** One command, one transaction: an error result rolls back state, outbox rows and DR together (PLT-1). */
export function runCommand<TIn extends z.ZodType, TOut>(
  definition: CommandDefinition<string, TIn, TOut>,
  actor: ActorContext,
  input: z.input<TIn>,
): Promise<Result<TOut>> {
  return transaction(getDb(), actor, (tx) => executeCommand(definition, commandEnvironment(tx, actor), input));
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
