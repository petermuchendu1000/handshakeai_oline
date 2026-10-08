/**
 * Queries and the query registry (03 §2.6, 33 §2.4). A contract declares the descriptor
 * (`queryDescriptor`), the owning module implements it (`defineQuery`), and the composition root
 * registers implementations, so modules call each other's queries without importing each other.
 */
import type { z } from 'zod';
import type { ActorContext } from './actor';
import type { FlagsClient } from './flags';
import type { ParameterReader } from './parameters';
import { err, kernelError, ok, type ErrorCode, type Result } from './result';
import { isSchemaName, type SchemaName } from './schemas';
import type { Clock, Instant } from './time';
import type { DbTransaction } from './transaction';

/** `GetX`, `ListX`, `CountX`, `SearchX` and the other names module documents declare (00 §6). */
export const QUERY_NAME_PATTERN = /^([a-z]+)\.([A-Z][A-Za-z0-9]*)$/;

export interface QueryDescriptor<TName extends string = string, TIn extends z.ZodType = z.ZodType, TOut extends z.ZodType = z.ZodType> {
  readonly kind: 'query';
  readonly name: TName;
  readonly module: SchemaName;
  readonly input: TIn;
  readonly output: TOut;
  /** Caller-visible error codes (33 §2.4 step 1). */
  readonly errors: readonly ErrorCode[];
}

export type AnyQueryDescriptor = QueryDescriptor<string, z.ZodType, z.ZodType>;

function moduleOfName(name: string, kind: string): SchemaName {
  const m = QUERY_NAME_PATTERN.exec(name);
  const schema = m?.[1] ?? '';
  if (!m || !isSchemaName(schema)) throw new Error(`${kind} name ${name} is not <schema>.<PascalCase> (00 §6)`);
  return schema;
}

export function queryDescriptor<const TName extends string, TIn extends z.ZodType, TOut extends z.ZodType>(spec: {
  name: TName;
  input: TIn;
  output: TOut;
  errors?: readonly ErrorCode[];
}): QueryDescriptor<TName, TIn, TOut> {
  return { kind: 'query', name: spec.name, module: moduleOfName(spec.name, 'Query'), input: spec.input, output: spec.output, errors: spec.errors ?? [] };
}

/** Calls a query through the registry: `ctx.query(GetPayOwed, tx, { practitionerId })`. */
export type QueryCaller = <D extends AnyQueryDescriptor>(descriptor: D, tx: DbTransaction, input: z.input<D['input']>) => Promise<Result<z.output<D['output']>>>;

export interface QueryContext {
  readonly actor: ActorContext;
  readonly tx: DbTransaction;
  readonly now: Instant;
  readonly clock: Clock;
  readonly query: QueryCaller;
  readonly getParameter: ParameterReader['getParameter'];
  readonly flags: FlagsClient;
}

export interface QueryDefinition<D extends AnyQueryDescriptor = AnyQueryDescriptor> {
  readonly descriptor: D;
  authorize?(actor: ActorContext, input: z.output<D['input']>): boolean | Promise<boolean>;
  handler(ctx: QueryContext, input: z.output<D['input']>): Promise<Result<z.input<D['output']>>>;
}

export function defineQuery<D extends AnyQueryDescriptor>(
  descriptor: D,
  implementation: Omit<QueryDefinition<D>, 'descriptor'>,
): QueryDefinition<D> {
  return { descriptor, ...implementation };
}

/** Runs one query definition: input validation, authorisation, handler, output contract. */
export async function executeQuery<D extends AnyQueryDescriptor>(
  definition: QueryDefinition<D>,
  ctx: QueryContext,
  rawInput: unknown,
): Promise<Result<z.output<D['output']>>> {
  const { descriptor } = definition;
  const input = descriptor.input.safeParse(rawInput);
  if (!input.success) {
    return err(kernelError(descriptor.module, 'inputInvalid', { query: descriptor.name, issues: input.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) }));
  }
  const data = input.data as z.output<D['input']>;
  if (definition.authorize && !(await definition.authorize(ctx.actor, data))) {
    return err(kernelError(descriptor.module, ctx.actor.kind === 'anonymous' ? 'unauthenticated' : 'forbidden', { query: descriptor.name }));
  }
  const result = await definition.handler(ctx, data);
  if (!result.ok) return result;
  const output = descriptor.output.safeParse(result.value);
  if (!output.success) {
    return err(kernelError(descriptor.module, 'outputInvalid', { query: descriptor.name, issues: output.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) }));
  }
  return ok(output.data as z.output<D['output']>);
}

/** Registry wired by the composition root (apps/web/src/server/composition.ts). */
export class QueryRegistry {
  readonly #definitions = new Map<string, QueryDefinition>();

  register(definition: QueryDefinition): this {
    const name = definition.descriptor.name;
    if (this.#definitions.has(name)) throw new Error(`Query ${name} is registered twice`);
    this.#definitions.set(name, definition);
    return this;
  }

  has(name: string): boolean {
    return this.#definitions.has(name);
  }

  names(): string[] {
    return [...this.#definitions.keys()].sort();
  }

  get(name: string): QueryDefinition | undefined {
    return this.#definitions.get(name);
  }

  /**
   * Builds the `ctx.query` function for a request. The callee runs with the caller's actor and
   * transaction (queries are read-only and may run in any direction, 03 §2.6 rule 2).
   */
  caller(base: Omit<QueryContext, 'query' | 'tx'>): QueryCaller {
    const call: QueryCaller = async (descriptor, tx, input) => {
      const definition = this.#definitions.get(descriptor.name);
      if (!definition) return err(kernelError(descriptor.module, 'queryNotRegistered', { query: descriptor.name }));
      return executeQuery(definition, { ...base, tx, query: call }, input) as never;
    };
    return call;
  }
}

export function moduleOfQualifiedName(name: string): SchemaName {
  return moduleOfName(name, 'Command or query');
}
