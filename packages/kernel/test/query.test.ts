import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { QueryRegistry, defineQuery, ok, queryDescriptor } from '../src/index';
import { fakeEnvironment, fakeTx, staffActor } from './helpers';

const GetPayOwed = queryDescriptor({
  name: 'pay.GetPayOwed',
  input: z.object({ practitionerId: z.string() }),
  output: z.object({ owedMinor: z.string(), unknown: z.boolean() }),
});
const GetClosureStatus = queryDescriptor({ name: 'iam.GetAccountClosureStatus', input: z.object({ practitionerId: z.string() }), output: z.object({ blocked: z.boolean() }) });

describe('query registry (03 §2.6, 33 §2.4)', () => {
  test('a module calls another module’s query through the registry with the caller’s transaction', async () => {
    const { env, registry } = fakeEnvironment();
    registry.register(defineQuery(GetPayOwed, { handler: async () => ok({ owedMinor: '0', unknown: false }) }));
    registry.register(
      defineQuery(GetClosureStatus, {
        handler: async (ctx, input) => {
          const owed = await ctx.query(GetPayOwed, ctx.tx, { practitionerId: input.practitionerId });
          if (!owed.ok) return owed;
          return ok({ blocked: owed.value.unknown || owed.value.owedMinor !== '0' });
        },
      }),
    );
    const result = await env.query(GetClosureStatus, env.tx, { practitionerId: 'p' });
    expect(result).toEqual({ ok: true, value: { blocked: false } });
  });

  test('unregistered queries, bad input and contract-breaking output are errors', async () => {
    const registry = new QueryRegistry();
    const clock = { now: () => '2026-10-16T09:12:03.120Z' as never };
    const call = registry.caller({ actor: staffActor, now: clock.now(), clock, getParameter: async () => ok(null as never), flags: { evaluate: async () => ({}) as never } });
    const tx = fakeTx(staffActor, []);
    const missing = await call(GetPayOwed, tx, { practitionerId: 'p' });
    expect(!missing.ok && missing.error.code).toBe('PAY.QUERY_NOT_REGISTERED');
    registry.register(defineQuery(GetPayOwed, { handler: async () => ok({ owedMinor: 12 as never, unknown: false }) }));
    const broken = await call(GetPayOwed, tx, { practitionerId: 'p' });
    expect(!broken.ok && broken.error.code).toBe('PAY.OUTPUT_INVALID');
    const bad = await call(GetPayOwed, tx, {} as never);
    expect(!bad.ok && bad.error.code).toBe('PAY.INPUT_INVALID');
  });

  test('registering a query twice throws', () => {
    const registry = new QueryRegistry();
    const def = defineQuery(GetPayOwed, { handler: async () => ok({ owedMinor: '0', unknown: false }) });
    registry.register(def);
    expect(() => registry.register(def)).toThrow();
    expect(registry.names()).toEqual(['pay.GetPayOwed']);
  });

  test('authorize can deny', async () => {
    const registry = new QueryRegistry();
    const clock = { now: () => '2026-10-16T09:12:03.120Z' as never };
    registry.register(defineQuery(GetPayOwed, { authorize: () => false, handler: async () => ok({ owedMinor: '0', unknown: false }) }));
    const call = registry.caller({ actor: staffActor, now: clock.now(), clock, getParameter: async () => ok(null as never), flags: { evaluate: async () => ({}) as never } });
    const denied = await call(GetPayOwed, fakeTx(staffActor, []), { practitionerId: 'p' });
    expect(!denied.ok && denied.error.code).toBe('PAY.FORBIDDEN');
  });
});
