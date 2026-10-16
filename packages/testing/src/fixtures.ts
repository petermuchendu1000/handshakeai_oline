/**
 * Actor builders and a command environment wired with fakes (33 §7.6 `actorFor(persona)`; the
 * real-Postgres harness lives beside the integration tests once the first migrations exist).
 */
import {
  QueryRegistry,
  type ActorContext,
  type CommandEnvironment,
  type DbTransaction,
  type FlagsClient,
  type IdGenerator,
  type ParameterReader,
  type SchemaName,
  type StaffRole,
} from '@pantheons/kernel';
import { FakeClock, SeededIdGenerator } from './fakes/clock';
import { InMemoryOutbox, emitTo } from './fakes/events';
import { FakeAuditRecorder, FakeDecisionRecorder, FakeIdempotencyStore, withFlags, withParameters } from './fakes/kernel';

export interface ActorOverrides {
  readonly ids?: IdGenerator;
  readonly correlationId?: string;
  readonly locale?: string;
  readonly timeZone?: string;
}

const defaultIds = new SeededIdGenerator(new FakeClock(), 7);

function base(overrides: ActorOverrides): Pick<ActorContext, 'correlationId' | 'locale' | 'timeZone'> {
  const ids = overrides.ids ?? defaultIds;
  return { correlationId: overrides.correlationId ?? ids.newId(), locale: overrides.locale ?? 'en', timeZone: overrides.timeZone ?? 'UTC' };
}

export const actors = {
  practitioner(overrides: ActorOverrides & { userId?: string; practitionerId?: string } = {}): ActorContext {
    const ids = overrides.ids ?? defaultIds;
    return { kind: 'practitioner', userId: overrides.userId ?? ids.newId(), practitionerId: overrides.practitionerId ?? ids.newId(), sessionId: ids.newId(), ...base(overrides) };
  },
  labMember(overrides: ActorOverrides & { userId?: string; labOrgId?: string } = {}): ActorContext {
    const ids = overrides.ids ?? defaultIds;
    return { kind: 'lab_member', userId: overrides.userId ?? ids.newId(), labOrgId: overrides.labOrgId ?? ids.newId(), sessionId: ids.newId(), ...base(overrides) };
  },
  staff(roles: readonly StaffRole[], overrides: ActorOverrides & { userId?: string } = {}): ActorContext {
    const ids = overrides.ids ?? defaultIds;
    return { kind: 'staff', userId: overrides.userId ?? ids.newId(), staffRoles: roles, sessionId: ids.newId(), ...base(overrides) };
  },
  apiKey(overrides: ActorOverrides & { apiKeyId?: string; labOrgId?: string } = {}): ActorContext {
    const ids = overrides.ids ?? defaultIds;
    return { kind: 'api_key', userId: null, apiKeyId: overrides.apiKeyId ?? ids.newId(), labOrgId: overrides.labOrgId ?? ids.newId(), ...base(overrides) };
  },
  system(job: `${SchemaName}.${string}`, overrides: ActorOverrides = {}): ActorContext {
    return { kind: 'system', userId: null, job, ...base(overrides) };
  },
  anonymous(overrides: ActorOverrides = {}): ActorContext {
    return { kind: 'anonymous', userId: null, ...base(overrides) };
  },
};

/** A transaction stand-in that records role switches (no database). */
export class FakeTransaction implements DbTransaction {
  constructor(
    readonly actor: ActorContext,
    readonly role: DbTransaction['role'] = actor.kind === 'anonymous' ? 'anon' : actor.kind === 'system' ? 'app_system' : 'authenticated',
    readonly roleLog: string[] = [],
  ) {}

  async asWriter<T>(schema: SchemaName, fn: (writer: DbTransaction) => Promise<T>): Promise<T> {
    this.roleLog.push(`writer_${schema}`);
    try {
      return await fn(new FakeTransaction(this.actor, `writer_${schema}`, this.roleLog));
    } finally {
      this.roleLog.push(this.role);
    }
  }
}

export interface TestEnvironment {
  readonly env: CommandEnvironment;
  readonly clock: FakeClock;
  readonly ids: SeededIdGenerator;
  readonly outbox: InMemoryOutbox;
  readonly decisions: FakeDecisionRecorder;
  readonly audit: FakeAuditRecorder;
  /** The claims `executeCommand` made for a declared `idempotencyKey` (26 §4.9 item 3). */
  readonly idempotency: FakeIdempotencyStore;
  readonly registry: QueryRegistry;
  readonly tx: FakeTransaction;
}

/** Everything `executeCommand` needs, with fakes, for one module's command tests. */
export function testCommandEnvironment(options: {
  module: SchemaName;
  actor: ActorContext;
  parameters?: Readonly<Record<string, unknown>> | ParameterReader;
  flags?: Readonly<Record<string, boolean | string>> | FlagsClient;
  registry?: QueryRegistry;
  clock?: FakeClock;
  seed?: number;
}): TestEnvironment {
  const clock = options.clock ?? new FakeClock();
  const ids = new SeededIdGenerator(clock, options.seed ?? 1);
  const outbox = new InMemoryOutbox();
  const decisions = new FakeDecisionRecorder(ids);
  const audit = new FakeAuditRecorder(ids);
  const idempotency = new FakeIdempotencyStore();
  const registry = options.registry ?? new QueryRegistry();
  const parameters = options.parameters && 'getParameter' in options.parameters ? (options.parameters as ParameterReader) : withParameters((options.parameters as Record<string, unknown> | undefined) ?? {});
  const flags = options.flags && 'evaluate' in options.flags ? (options.flags as FlagsClient) : withFlags((options.flags as Record<string, boolean | string> | undefined) ?? {});
  const tx = new FakeTransaction(options.actor);
  const env: CommandEnvironment = {
    actor: options.actor,
    tx,
    clock,
    query: registry.caller({ actor: options.actor, now: clock.now(), clock, getParameter: (k, at) => parameters.getParameter(k, at), flags }),
    emit: emitTo(outbox, { module: options.module, actor: options.actor, clock, ids }),
    decisions,
    audit,
    parameters,
    flags,
    idempotency,
  };
  return { env, clock, ids, outbox, decisions, audit, registry, tx, idempotency };
}
