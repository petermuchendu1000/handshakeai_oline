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
   * RecordAudit (26 §4.6): one `platform.audit_log` row in this transaction, actor and correlation id from
   * `ctx.actor`. Call it inside `asWriter` (or from a system actor): `platform.record_audit` accepts writer and
   * system roles. Returns the audit row id.
   */
  recordAudit(entry: AuditEntry): Promise<string>;
  /** `set local role writer_<schema>` for the callback; only the command's own schema. */
  asWriter<T>(schema: SchemaName, fn: (writer: DbTransaction) => Promise<T>): Promise<T>;
  readonly getParameter: ParameterReader['getParameter'];
  readonly flags: FlagsClient;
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
}

interface CommandSpecBase<TName extends string, TIn extends z.ZodType, TOut> {
  name: TName;
  input: TIn;
  output?: z.ZodType<TOut>;
  commitments?: readonly CommitmentId[];
  errors?: readonly ErrorCode[];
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
};

export type AnyCommandDefinition = CommandDefinition<string, z.ZodType, unknown>;

export function defineCommand<const TName extends string, TIn extends z.ZodType, TOut>(
  spec: CommandSpec<TName, TIn, TOut>,
): CommandDefinition<TName, TIn, TOut> {
  const module = moduleOfQualifiedName(spec.name);
  if (spec.consequential && !/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/.test(spec.reasonFamily)) {
    throw new Error(`${spec.name}: reasonFamily ${spec.reasonFamily} is not a reason-code family`);
  }
  return { ...spec, kind: 'command', module };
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
  };

  let result: Result<TOut>;
  try {
    result = await definition.handler(ctx, input);
  } catch (error) {
    const details = driverErrorDetails(error);
    if (details === null) throw error;                         // a programming error: let it surface as a crash
    return err(kernelError(module, 'internal', { command: definition.name, ...details }));
  }
  if (!result.ok) return result;
  if (definition.consequential && decisions.length === 0) {
    return err(kernelError(module, 'decisionRecordMissing', { command: definition.name }));
  }
  if (definition.output) {
    const output = definition.output.safeParse(result.value);
    if (!output.success) return err(kernelError(module, 'outputInvalid', { command: definition.name, issues: issues(output.error) }));
    return ok(output.data);
  }
  return result;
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
