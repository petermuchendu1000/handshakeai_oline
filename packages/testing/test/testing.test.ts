import fc from 'fast-check';
import { actorContextSchema, defineCommand, executeCommand, hasStaffRole, money, ok, parseTypedId, typedId, type Result } from '@pantheons/kernel';
import { PayStatementPublished } from '@pantheons/contracts/pay';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  FakeClock,
  FakeDurableProcess,
  FakeKeyWrap,
  InMemoryEventBus,
  actors,
  currencyArb,
  instantArb,
  moneyArb,
  moneyListArb,
  seededRandom,
  testCommandEnvironment,
  typedIdArb,
  withParameters,
} from '../src/index';

describe('actor builders', () => {
  test('every builder yields a valid ActorContext (00 §5.1)', () => {
    for (const actor of [actors.practitioner(), actors.labMember(), actors.staff(['qa_lead']), actors.apiKey(), actors.system('pay.prepare_pay_run'), actors.anonymous()]) {
      expect(actorContextSchema.safeParse(actor).success).toBe(true);
    }
  });
});

describe('fakes', () => {
  test('FakeClock moves only when told', () => {
    const clock = new FakeClock('2026-10-16T09:00:00Z');
    expect(clock.now()).toBe('2026-10-16T09:00:00.000Z');
    clock.advanceSeconds(90);
    expect(clock.now()).toBe('2026-10-16T09:01:30.000Z');
  });

  test('seeded randomness is reproducible', () => {
    expect(seededRandom(42).bytes(8)).toEqual(seededRandom(42).bytes(8));
    expect(seededRandom(42).bytes(8)).not.toEqual(seededRandom(43).bytes(8));
  });

  test('a command runs end to end against the fakes: DR, outbox seq, writer role', async () => {
    const actor = actors.staff(['finance_approver']);
    const t = testCommandEnvironment({ module: 'pay', actor });
    const publish = defineCommand({
      name: 'pay.PublishStatement',
      input: z.object({ statementId: typedId('stm'), cycleId: typedId('cyc') }),
      consequential: true,
      reasonFamily: 'PAY-RUN',
      authorize: (a) => hasStaffRole(a, 'finance_approver'),
      handler: async (ctx, input): Promise<Result<number>> => {
        await ctx.asWriter('pay', async () => ctx.recordAudit({ action: 'publish', objectType: 'statement', objectId: null }));
        const dr = await ctx.recordDecision({ action: 'PAY-RUN/publish', reasonCode: 'PAY-RUN/statement', reasoning: 'Statement published for the cycle.', subject: { type: 'statement', id: input.statementId }, commitments: ['C5'] });
        if (!dr.ok) return dr;
        const payload = { statement_id: input.statementId, ref: 'ST-7K2QMA', cycle_id: input.cycleId, net: { amount_minor: '124000', currency: 'USD' }, scheduled_pay_on: '2026-10-23' };
        const first = await ctx.emit(PayStatementPublished, payload, { aggregateId: input.statementId });
        const second = await ctx.emit(PayStatementPublished, payload, { aggregateId: input.statementId });
        if (!first.ok) return first;
        if (!second.ok) return second;
        return ok(second.value.aggregateSeq);
      },
    });
    const ids = fc.sample(typedIdArb(['stm', 'cyc']), 2);
    const stm = ids.find((i) => i.startsWith('stm_')) ?? 'stm_01J9Z3K5QH8N4V2T7XW6YB0CDE';
    const cyc = ids.find((i) => i.startsWith('cyc_')) ?? 'cyc_01J9Z3K5QH8N4V2T7XW6YB0CDE';
    const result = await executeCommand(publish, t.env, { statementId: stm, cycleId: cyc });
    expect(result).toEqual({ ok: true, value: 2 });
    expect(t.decisions.decisions).toHaveLength(1);
    expect(t.outbox.events.map((e) => e.aggregateSeq)).toEqual([1, 2]);
    expect(t.outbox.events[0]?.decision_record_id).toBe(t.decisions.decisions[0]?.decisionRecordId);
    expect(t.tx.roleLog).toEqual(['writer_pay', 'authenticated']);
    expect(t.audit.rows).toMatchObject([{ action: 'publish', role: 'writer_pay', actorKind: 'staff', correlationId: actor.correlationId }]);
  });

  test('parameters fail closed when missing (PLATFORM.PARAMETER_MISSING)', async () => {
    const params = withParameters({ 'C4.appeal_sla_business_days': 10 });
    const at = '2026-10-16T09:00:00.000Z' as never;
    expect(await params.getParameter('C4.appeal_sla_business_days', at)).toMatchObject({ ok: true, value: { value: 10, source: 'commitment' } });
    const missing = await params.getParameter('work.idle_hold_minutes', at);
    expect(!missing.ok && missing.error.code).toBe('PLATFORM.PARAMETER_MISSING');
  });

  test('event bus records ids only; durable process instances are idempotent', async () => {
    const bus = new InMemoryEventBus();
    await bus.sendIds('domain-events', ['a', 'b']);
    expect(bus.idsOn('domain-events')).toEqual(['a', 'b']);
    const wf = new FakeDurableProcess();
    expect((await wf.start('PayRunWorkflow', 'run_1', {})).alreadyExisted).toBe(false);
    expect((await wf.start('PayRunWorkflow', 'run_1', {})).alreadyExisted).toBe(true);
  });

  test('FakeKeyWrap really wraps and unwraps a DEK with AES-KW (ADR-0017)', async () => {
    const kw = new FakeKeyWrap();
    const dek = new Uint8Array(32).map((_, i) => i);
    const kek = kw.activeKekId('pii');
    expect(kek).toBe('kek_pii_v1');
    const wrapped = await kw.wrap(kek, dek);
    expect(wrapped.byteLength).toBe(40);
    expect(await kw.unwrap(kek, wrapped)).toEqual(dek);
    await expect(kw.unwrap('kek_pii_v9', wrapped)).rejects.toThrow(/fails closed/);
  });
});

describe('arbitraries (33 §7.4)', () => {
  test('money arbitraries are non-negative integers in one currency', () => {
    fc.assert(
      fc.property(moneyArb(), (m) => {
        expect(m.amountMinor >= 0n && /^[A-Z]{3}$/.test(m.currency)).toBe(true);
      }),
    );
    fc.assert(
      fc.property(moneyListArb(), currencyArb(), (list, c) => {
        if (list.length === 0) return;
        const cur = list[0]?.currency ?? c;
        expect(money.sum(list, cur).amountMinor).toBe(list.reduce((a, m) => a + m.amountMinor, 0n));
      }),
    );
  });

  test('typed ID arbitraries round-trip and instants are canonical', () => {
    fc.assert(
      fc.property(typedIdArb('brf'), (id) => {
        expect(parseTypedId(id, 'brf')?.canonical).toBe(id);
      }),
    );
    fc.assert(
      fc.property(instantArb(), (at) => {
        expect(at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      }),
    );
  });
});
