/** Minimal in-test fakes; the reusable fakes live in @pantheons/testing (which depends on the kernel). */
import {
  QueryRegistry,
  formatTypedId,
  instant,
  ok,
  prepareEvent,
  uuidV7FromParts,
  type ActorContext,
  type AuditRecord,
  type CommandEnvironment,
  type DbTransaction,
  type OutgoingEvent,
  type RecordDecisionInput,
  type SchemaName,
} from '../src/index';

export const CORRELATION = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e57';
export const USER = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55';

export const staffActor: ActorContext = {
  kind: 'staff',
  userId: USER,
  staffRoles: ['finance_approver'],
  correlationId: CORRELATION,
  locale: 'en',
  timeZone: 'UTC',
};

export function fakeTx(actor: ActorContext, writes: string[]): DbTransaction {
  const tx: DbTransaction = {
    role: 'authenticated',
    actor,
    async asWriter(schema: SchemaName, fn) {
      writes.push(`writer_${schema}`);
      return fn({ ...tx, role: `writer_${schema}` });
    },
  };
  return tx;
}

export function fakeEnvironment(actor: ActorContext = staffActor): {
  env: CommandEnvironment;
  emitted: OutgoingEvent[];
  decisions: RecordDecisionInput[];
  audits: { role: string; record: AuditRecord }[];
  writes: string[];
  registry: QueryRegistry;
} {
  const audits: { role: string; record: AuditRecord }[] = [];
  const emitted: OutgoingEvent[] = [];
  const decisions: RecordDecisionInput[] = [];
  const writes: string[] = [];
  const registry = new QueryRegistry();
  const clock = { now: () => instant('2026-10-16T09:12:03.120Z') };
  let n = 0;
  const env: CommandEnvironment = {
    actor,
    tx: fakeTx(actor, writes),
    clock,
    query: registry.caller({ actor, now: clock.now(), clock, getParameter: async () => ok({ key: 'x', value: 1, versionNo: 1, effectiveFrom: clock.now(), source: 'config' as const }) as never, flags: { evaluate: async () => ({}) as never } }),
    emit: async (descriptor, payload, meta) => {
      n += 1;
      const prepared = prepareEvent(descriptor, payload, meta, {
        emittingModule: descriptor.producer,
        actor,
        eventId: uuidV7FromParts(1_760_000_000_000 + n, new Uint8Array(10).fill(n)),
        occurredAt: clock.now(),
        release: 'test',
      });
      if (!prepared.ok) return prepared;
      emitted.push(prepared.value);
      return ok({ id: prepared.value.id, type: descriptor.type, version: descriptor.version, aggregateSeq: n });
    },
    decisions: {
      recordDecision: async (input) => {
        decisions.push(input);
        return ok({ decisionRecordId: formatTypedId('dcr', USER), ref: 'DR-2026-10-16-000001' });
      },
    },
    audit: {
      recordAudit: async (tx, record) => {
        audits.push({ role: tx.role, record });
        return USER;
      },
    },
    parameters: { getParameter: async (key) => ok({ key, value: 10, versionNo: 1, effectiveFrom: clock.now(), source: 'config' as const }) as never },
    flags: { evaluate: async (keys) => Object.fromEntries(keys.map((k) => [k, false])) as never },
  };
  return { env, emitted, decisions, audits, writes, registry };
}
