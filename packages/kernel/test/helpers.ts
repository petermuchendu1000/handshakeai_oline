/** Minimal in-test fakes; the reusable fakes live in @pantheons/testing (which depends on the kernel). */
import {
  IdempotencyRefused,
  QueryRegistry,
  appError,
  formatTypedId,
  instant,
  fail,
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
  idempotencyCalls: { call: 'claim' | 'complete'; role: string; command: string; key: string }[];
} {
  const audits: { role: string; record: AuditRecord }[] = [];
  const emitted: OutgoingEvent[] = [];
  const decisions: RecordDecisionInput[] = [];
  const writes: string[] = [];
  /** Claim/complete calls `executeCommand` made, with the role they ran under (26 §4.9 item 3). */
  const idempotencyCalls: { call: 'claim' | 'complete'; role: string; command: string; key: string }[] = [];
  const keys = new Map<string, { request: string; status: 'in_progress' | 'completed'; response: unknown }>();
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
    // 26's claim/complete in memory, with the three answers the real function gives (26 §3.3), so a kernel test
    // can see that a claim happened, that a replay returns the stored response and that reuse is refused.
    idempotency: {
      claim: async (tx, input) => {
        const id = `${input.command}\u0000${input.key}`;
        const request = JSON.stringify(input.request);
        const existing = keys.get(id);
        idempotencyCalls.push({ call: 'claim', role: tx.role, command: input.command, key: input.key });
        if (existing) {
          if (existing.request !== request) throw new IdempotencyRefused(appError({ code: 'PLATFORM.IDEMPOTENCY_KEY_REUSED', category: 'validation' }));
          if (existing.status === 'in_progress') throw new IdempotencyRefused(appError({ code: 'PLATFORM.CONFLICT', category: 'conflict' }));
          return ok({ outcome: 'replay' as const, response: existing.response });
        }
        keys.set(id, { request, status: 'in_progress', response: null });
        return ok({ outcome: 'claimed' as const });
      },
      complete: async (tx, input) => {
        const id = `${input.command}\u0000${input.key}`;
        const existing = keys.get(id);
        idempotencyCalls.push({ call: 'complete', role: tx.role, command: input.command, key: input.key });
        if (!existing) throw new IdempotencyRefused(appError({ code: 'PLATFORM.CONFLICT', category: 'conflict' }));
        keys.set(id, { ...existing, status: 'completed', response: input.response });
        return ok(undefined);
      },
    },
  };
  return { env, emitted, decisions, audits, writes, registry, idempotencyCalls };
}
