/**
 * Commands (00 §10, §12.1). `defineCommand` declares a command; `executeCommand` runs it with the
 * kernel guards every module gets for free: input validation, authorisation, writer-role fencing,
 * producer fencing for events, and the Decision Record rule for consequential commands.
 */
import type { z } from 'zod';
import type { ActorContext } from './actor';
import { auditRecordFor, type AuditEntry, type AuditRecorder } from './audit';
import type { CommitmentId, DecisionRecorder, RecordDecisionInput, RecordedDecision } from './decision';
import type { EmitFn, EmitMeta } from './events';
import type { FlagsClient } from './flags';
import { declaresIdempotencyKey, idempotencyKeyOf, IdempotencyRefused, type IdempotencyClaim, type IdempotencyDisposition, type IdempotencyStore } from './idempotency';
import type { ParameterReader } from './parameters';
import { moduleOfQualifiedName, type QueryCaller } from './query';
import { err, kernelError, ok, type ErrorCode, type Result } from './result';
import type { SchemaName } from './schemas';
import type { Clock, Instant } from './time';
import type { DbTransaction } from './transaction';

export interface CommandContext {
  readonly actor: ActorContext;
  readonly tx: DbTransaction;
  /** One consistent instant per command (00 §7.2). */
  readonly now: Instant;
  readonly clock: Clock;
  /** Qualified name of the running command. */
  readonly command: string;
  readonly query: QueryCaller;
  readonly emit: EmitFn;
  recordDecision(input: RecordDecisionInput): Promise<Result<RecordedDecision>>;
  /**
   * Declare that this run of a `consequential` command decided nothing, and why — for a sweep that found an
   * empty set and therefore wrote nothing.
   *
   * `consequential` is a property of the command, not of the run: it means "when this command acts, it makes a
   * decision that must be recorded". A sweep job that finds nothing has not acted. The kernel cannot see that
   * for itself (it cannot know what was written), so without this the only way to pass its check is to invent a
   * Decision Record for "nothing happened" — which would put a false entry in an append-only record that
   * CLAUDE.md principle 2 makes permanent, to satisfy a check.
   *
   * **Silence is still an error.** This is not a way to opt out of the DR rule: it is a positive statement, with
   * a reason, that nothing was owed. A command that simply forgets to record one still fails.
   *
   * Found because `iam.LapseUnconfirmedReviewItems` returned `ok({ lapsed: 0 })` on its idle run and the kernel
   * answered `IAM.DECISION_RECORD_MISSING` — so the quarterly-access-review sweep reported an internal error on
   * every tick that had nothing to lapse, which is most of them.
   */
  noDecisionOwed(reason: string): void;
  /**
   * RecordAudit (26 §4.6): one `platform.audit_log` row in this transaction, actor and correlation id from
   * `ctx.actor`. Call it inside `asWriter` (or from a system actor): `platform.record_audit` accepts writer and
   * system roles. Returns the audit row id.
   */
  recordAudit(entry: AuditEntry): Promise<string>;
  /** `set local role writer_<schema>` for the callback; only the command's own schema. */
  asWriter<T>(schema: SchemaName, fn: (writer: DbTransaction) => Promise<T>): Promise<T>;
  readonly getParameter: ParameterReader['getParameter'];
  readonly flags: FlagsClient;
  /**
   * 26's idempotency claim/complete, so a command that builds a `CommandEnvironment` to run another command in
   * the same transaction (`modules/staffing/src/commands/_env.ts`) passes it on rather than handing the inner
   * command an environment that fails closed on a declared key.
   */
  readonly idempotency?: IdempotencyStore;
}

/** What the composition root supplies to run a command (everything except per-command tracking). */
export interface CommandEnvironment {
  readonly actor: ActorContext;
  readonly tx: DbTransaction;
  readonly clock: Clock;
  readonly query: QueryCaller;
  readonly emit: EmitFn;
  readonly decisions: DecisionRecorder;
  readonly audit: AuditRecorder;
  readonly parameters: ParameterReader;
  readonly flags: FlagsClient;
  /**
   * 26's `ClaimIdempotencyKey` / `CompleteIdempotencyKey` (26 §4.9 item 3).
   *
   * Optional on the interface, but NOT optional in effect: when a command carries an `idempotencyKey` and this is
   * absent, `executeCommand` refuses the command rather than running it without its retry guard. That is the
   * stronger of the two designs. A required property is only checked where TypeScript can see the literal, so an
   * environment widened with `as never`, built in JavaScript, or spread from a partial still slips through — while
   * failing closed catches every one of them at run time and names the cause. Silently dropping the guard is the
   * exact defect this port closes (ADR-0042), so it must not be reachable by forgetting to wire a field.
   */
  readonly idempotency?: IdempotencyStore;
}

interface CommandSpecBase<TName extends string, TIn extends z.ZodType, TOut> {
  name: TName;
  input: TIn;
  output?: z.ZodType<TOut>;
  commitments?: readonly CommitmentId[];
  errors?: readonly ErrorCode[];
  /**
   * Who honours `idempotencyKey`. Omitted means `kernel`: `executeCommand` claims the key before the handler and
   * completes it after, per 26 §4.9 item 3. Set `handler` ONLY when the command already carries a stronger
   * module-local natural key (a unique index or a derived primary key); the tripwire test holds the closed list.
   */
  idempotency?: IdempotencyDisposition;
  authorize(actor: ActorContext, input: z.output<TIn>): boolean | Promise<boolean>;
  handler(ctx: CommandContext, input: z.output<TIn>): Promise<Result<TOut>>;
}

/** A consequential command forces a Decision Record and declares its reason-code family (33 §2.5 check 5). */
export type CommandSpec<TName extends string, TIn extends z.ZodType, TOut> =
  | (CommandSpecBase<TName, TIn, TOut> & { consequential: true; reasonFamily: string })
  | (CommandSpecBase<TName, TIn, TOut> & { consequential: false; reasonFamily?: undefined });

export type CommandDefinition<TName extends string = string, TIn extends z.ZodType = z.ZodType, TOut = unknown> = CommandSpec<TName, TIn, TOut> & {
  readonly kind: 'command';
  readonly module: SchemaName;
  /** Whether the declared input schema carries an `idempotencyKey` (read by the tripwire test). */
  readonly declaresIdempotencyKey: boolean;
};

export type AnyCommandDefinition = CommandDefinition<string, z.ZodType, unknown>;

export function defineCommand<const TName extends string, TIn extends z.ZodType, TOut>(
  spec: CommandSpec<TName, TIn, TOut>,
): CommandDefinition<TName, TIn, TOut> {
  const module = moduleOfQualifiedName(spec.name);
  if (spec.consequential && !/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/.test(spec.reasonFamily)) {
    throw new Error(`${spec.name}: reasonFamily ${spec.reasonFamily} is not a reason-code family`);
  }
  return { ...spec, kind: 'command', module, declaresIdempotencyKey: declaresIdempotencyKey(spec.input) };
}

function issues(error: z.ZodError): { path: string; code: string }[] {
  return error.issues.map((i) => ({ path: i.path.join('.'), code: i.code }));
}

/**
 * A driver error that escaped a command handler. A `raise exception` from a guard, a denied privilege, a broken
 * constraint — postgres.js throws them with a five-character SQLSTATE in `code`, and a thrown error leaves the
 * request with no `Result` at all: the page 500s and the real cause (for example `permission denied for table
 * vetting.score_band_schemes`, a `select … for update` taken in the actor's base role instead of the module's
 * writer role) never reaches the error catalogue. Expected database refusals are mapped to the module's own codes
 * inside `infra/` (quality's and platform's `guarded`); anything that reaches here is a bug, so it comes back as
 * `<MODULE>.INTERNAL` — category `internal`, which 33 §8.4 sends to Sentry and 26 §4.9 gives an `ERR-` reference —
 * and the runner rolls the transaction back exactly as it does for any other error Result (37 §2, PLT-1).
 * The detail names the SQLSTATE, the constraint and the relation, because without the constraint name a broken
 * check looks like an unrelated internal error in every module (that is how the Decision Record subject-type gap
 * stayed invisible).
 */
function driverErrorDetails(error: unknown): Record<string, string> | null {
  if (typeof error !== 'object' || error === null) return null;
  const e = error as { code?: unknown; constraint_name?: unknown; table_name?: unknown; schema_name?: unknown };
  if (typeof e.code !== 'string' || !/^[0-9A-Z]{5}$/.test(e.code)) return null;
  // SQLSTATE, constraint and relation only. postgres.js puts the offending row in `detail` and often in `message`,
  // which can carry personal data (00 §9.1), so neither is copied into an error the caller may see or log.
  const text = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 120 ? v : null);
  const constraint = text(e.constraint_name);
  const relation = text(e.table_name);
  const schema = text(e.schema_name);
  return {
    sqlstate: e.code,
    ...(constraint !== null ? { constraint } : {}),
    ...(relation !== null ? { relation: schema !== null ? `${schema}.${relation}` : relation } : {}),
  };
}

/**
 * Runs a command. The caller owns the transaction and must roll it back when the result is not ok
 * (`@pantheons/db` `transaction()` does).
 */
export async function executeCommand<TName extends string, TIn extends z.ZodType, TOut>(
  definition: CommandDefinition<TName, TIn, TOut>,
  env: CommandEnvironment,
  rawInput: unknown,
): Promise<Result<TOut>> {
  const module = definition.module;
  const parsed = definition.input.safeParse(rawInput);
  if (!parsed.success) {
    return err(kernelError(module, 'inputInvalid', { command: definition.name, issues: issues(parsed.error) }));
  }
  const input = parsed.data;
  if (!(await definition.authorize(env.actor, input))) {
    return err(kernelError(module, env.actor.kind === 'anonymous' ? 'unauthenticated' : 'forbidden', { command: definition.name }));
  }

  const decisions: RecordedDecision[] = [];
  /** Set by `ctx.noDecisionOwed(reason)`; see that method on `CommandContext` for why silence is still an error. */
  let noDecisionReason: string | null = null;
  const now = env.clock.now();
  /** The handle of the innermost asWriter callback, so audit rows are written as writer_<module>. */
  let current: DbTransaction = env.tx;
  const ctx: CommandContext = {
    actor: env.actor,
    tx: env.tx,
    now,
    clock: env.clock,
    command: definition.name,
    query: env.query,
    emit: (descriptor, payload, meta: EmitMeta) => {
      const last = decisions.at(-1);
      const withDecision: EmitMeta =
        meta.decisionRecordId === undefined && last !== undefined ? { ...meta, decisionRecordId: last.decisionRecordId } : meta;
      if (descriptor.producer !== module) {
        return Promise.resolve(err(kernelError(module, 'eventProducerMismatch', { command: definition.name, type: descriptor.type })));
      }
      return env.emit(descriptor, payload, withDecision);
    },
    recordDecision: async (decisionInput) => {
      const recorded = await env.decisions.recordDecision(decisionInput);
      if (recorded.ok) decisions.push(recorded.value);
      return recorded;
    },
    noDecisionOwed: (reason) => {
      noDecisionReason = reason;
    },
    asWriter: (schema, fn) => {
      if (schema !== module) {
        return Promise.reject(new Error(`${definition.name} may write only through writer_${module}, not writer_${schema} (00 §2, B6)`));
      }
      return env.tx.asWriter(schema, async (writer) => {
        const previous = current;
        current = writer;
        try {
          return await fn(writer);
        } finally {
          current = previous;
        }
      });
    },
    recordAudit: (entry) => env.audit.recordAudit(current, auditRecordFor(env.actor, entry)),
    getParameter: (key, at) => env.parameters.getParameter(key, at),
    flags: env.flags,
    ...(env.idempotency !== undefined ? { idempotency: env.idempotency } : {}),
  };

  /** Typed output for a value that did not come from this run's handler (a replay). */
  const asOutput = (value: unknown): Result<TOut> => {
    if (!definition.output) return ok(value as TOut);
    const parsedOutput = definition.output.safeParse(value);
    if (!parsedOutput.success) return err(kernelError(module, 'outputInvalid', { command: definition.name, issues: issues(parsedOutput.error) }));
    return ok(parsedOutput.data);
  };

  /**
   * Claim the key FIRST in the command transaction (26 §4.9 item 3). `asWriter` because `EXECUTE` on
   * `platform.claim_idempotency_key` is granted to the `writer_<schema>` roles only, never to `authenticated`.
   * A claim is a row in this transaction, so an error result rolls it back with everything else (26 §3.3, PLT-1).
   */
  const key = definition.idempotency === 'handler' ? null : idempotencyKeyOf(input);
  const store = env.idempotency;
  if (key !== null && store === undefined) {
    // Fail closed (AP11). Running the command here would be the original defect: a key accepted and discarded.
    return err(kernelError(module, 'internal', { command: definition.name, reason: 'idempotency_store_not_wired' }));
  }
  if (key !== null && store !== undefined) {
    let claim: Result<IdempotencyClaim>;
    try {
      claim = await ctx.asWriter(module, (writer) => store.claim(writer, { actor: env.actor, command: definition.name, key, request: input }));
    } catch (error) {
      // A refusal travels as a throw because the raise aborted the transaction; see `IdempotencyRefused`.
      if (error instanceof IdempotencyRefused) return err(error.appError);
      throw error;
    }
    if (!claim.ok) return claim;                               // e.g. an actor that can hold no scope
    if (claim.value.outcome === 'replay') return asOutput(claim.value.response);
  }

  let result: Result<TOut>;
  try {
    result = await definition.handler(ctx, input);
  } catch (error) {
    const details = driverErrorDetails(error);
    if (details === null) throw error;                         // a programming error: let it surface as a crash
    return err(kernelError(module, 'internal', { command: definition.name, ...details }));
  }
  if (!result.ok) return result;
  if (definition.consequential && decisions.length === 0 && noDecisionReason === null) {
    return err(kernelError(module, 'decisionRecordMissing', { command: definition.name }));
  }
  const output = asOutput(result.value);
  if (!output.ok) return output;
  // ... and complete it LAST, so the stored response is exactly what this caller is handed and a retry replays it.
  if (key !== null && store !== undefined) {
    try {
      const completed = await ctx.asWriter(module, (writer) => store.complete(writer, { actor: env.actor, command: definition.name, key, response: output.value }));
      if (!completed.ok) return completed;
    } catch (error) {
      if (error instanceof IdempotencyRefused) return err(error.appError);
      throw error;
    }
  }
  return output;
}

/**
 * A command as a contract declares it (33 §2.4 step 5): the typed descriptor other modules see.
 * Kernel commands are exposed this way; their implementations call the `security definer` SQL
 * functions inside the caller's transaction.
 */
export interface CommandDescriptor<TName extends string = string, TIn extends z.ZodType = z.ZodType, TOut extends z.ZodType = z.ZodType> {
  readonly kind: 'command-descriptor';
  readonly name: TName;
  readonly module: SchemaName;
  readonly input: TIn;
  readonly output: TOut;
  readonly consequential: boolean;
  readonly kernel: boolean;
  readonly errors: readonly ErrorCode[];
}

export function commandDescriptor<const TName extends string, TIn extends z.ZodType, TOut extends z.ZodType>(spec: {
  name: TName;
  input: TIn;
  output: TOut;
  consequential?: boolean;
  kernel?: boolean;
  errors?: readonly ErrorCode[];
}): CommandDescriptor<TName, TIn, TOut> {
  return {
    kind: 'command-descriptor',
    name: spec.name,
    module: moduleOfQualifiedName(spec.name),
    input: spec.input,
    output: spec.output,
    consequential: spec.consequential ?? false,
    kernel: spec.kernel ?? false,
    errors: spec.errors ?? [],
  };
}
