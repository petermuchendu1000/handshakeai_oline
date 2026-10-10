/**
 * The provider-calling job flows against a fake runtime (L1). What matters here is the shape the money path depends
 * on: the work list is read first, the provider is called once per item, each answer goes back through a command, and
 * a rail that is unreachable is counted and left for the next run instead of throwing out of the job.
 */
import { fail, ok, type AnyQueryDescriptor, type CommandDefinition, type Result } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { pollPayouts, runDuePayouts, snapshotFxRates, syncPayeeStatus } from '../../src/flows/job-flows';
import type { PayRuntime } from '../../src/flows/runtime';
import { FakeRail } from '../../src/infra/rails/fake-rail';
import { RailUnavailableError, type PayoutRail } from '../../src/domain/ports';

const CORRELATION = '0192f1c4-0000-7000-8000-00000000000c';
const ATTEMPT = '0192f1c4-0000-7000-8000-000000000001';
const ACCOUNT = '0192f1c4-0000-7000-8000-000000000002';
const METHOD = '0192f1c4-0000-7000-8000-000000000003';

const account = { id: ACCOUNT, provider: 'stripe' as const, product: 'connect' as const, externalAccountRef: 'acct_fake', currency: 'GBP', mode: 'test' as const, secretsRef: 'PAY_FAKE' };

function runtime(answers: Record<string, unknown>, options: { rail?: PayoutRail; rates?: { base: string; quote: string; rate: string; fetchedAt: string }[] } = {}) {
  const calls: { name: string; input: unknown }[] = [];
  const rail = options.rail ?? new FakeRail('stripe_connect');
  const rt = {
    rails: { forAccount: () => rail },
    fx: { fetch: async () => options.rates ?? [] },
    sealer: { recipientRef: 'none', seal: async (b: Uint8Array) => b },
    store: { put: async () => undefined },
    command: async <TIn extends z.ZodType, TOut>(d: CommandDefinition<string, TIn, TOut>, _a: unknown, input: z.input<TIn>) => {
      calls.push({ name: d.name, input });
      return (answers[d.name] ?? ok({})) as Result<TOut>;
    },
    query: async <D extends AnyQueryDescriptor>(_d: D) => ok([]) as never,
    uploadSealed: async () => ({ fileId: ATTEMPT, sha256: 'a'.repeat(64) }),
    providerAccount: async () => account,
  } as unknown as PayRuntime;
  return { rt, calls, rail };
}

const dueAttempt = {
  payoutAttemptId: ATTEMPT, providerAccountId: ACCOUNT, idempotencyKey: 'pyt_0001', ourReference: 'pyt_0001',
  group: 'run_0001', providerPayeeRef: 'fake_payee', providerTransferRef: null, destinationCurrency: 'GBP',
};

describe('pay.execute_due_attempts', () => {
  test('sends each due attempt through the rail and applies the answer', async () => {
    const { rt, calls } = runtime({
      'pay.ListDuePayoutAttempts': ok({ due: 1, attempts: [dueAttempt] }),
      'pay.ExecutePayoutAttempt': ok({ providerAccountId: ACCOUNT, idempotencyKey: 'pyt_0001', amountMinor: '6000', currency: 'GBP', ourReference: 'pyt_0001' }),
      'pay.ApplyPayoutResult': ok({ status: 'in_transit' }),
    });
    const r = await runDuePayouts(rt, CORRELATION);
    expect(r.attempted).toBe(1);
    expect(r.applied).toBe(1);
    expect(calls.map((c) => c.name)).toEqual(['pay.ListDuePayoutAttempts', 'pay.ExecutePayoutAttempt', 'pay.ApplyPayoutResult']);
  });

  test('an attempt with no payee at the provider is skipped, not sent', async () => {
    const { rt, calls } = runtime({ 'pay.ListDuePayoutAttempts': ok({ due: 1, attempts: [{ ...dueAttempt, providerPayeeRef: null }] }) });
    const r = await runDuePayouts(rt, CORRELATION);
    expect(r.skipped).toBe(1);
    expect(calls.map((c) => c.name)).toEqual(['pay.ListDuePayoutAttempts']);
  });

  test('a work list that cannot be read does nothing at the provider', async () => {
    const { rt, calls } = runtime({ 'pay.ListDuePayoutAttempts': fail({ code: 'PAY.INTERNAL', category: 'internal' }) });
    const r = await runDuePayouts(rt, CORRELATION);
    expect(r).toEqual({ attempted: 0, applied: 0, unreachable: 0, skipped: 0 });
    expect(calls).toHaveLength(1);
  });
});

describe('pay.poll_payouts', () => {
  test('an unreachable rail is counted and left for the next run', async () => {
    const rail = { ...new FakeRail('stripe_connect'), getStatus: async () => { throw new RailUnavailableError('timeout'); } } as unknown as PayoutRail;
    const { rt, calls } = runtime({ 'pay.ListPayoutsToPoll': ok({ due: 1, attempts: [{ ...dueAttempt, providerTransferRef: 'fk_tr_1' }] }) }, { rail });
    const r = await pollPayouts(rt, CORRELATION);
    expect(r.unreachable).toBe(1);
    expect(r.applied).toBe(0);
    expect(calls.map((c) => c.name)).toEqual(['pay.ListPayoutsToPoll']);
  });

  test('a status the rail does answer is applied to the attempt', async () => {
    const { rt, calls } = runtime({
      'pay.ListPayoutsToPoll': ok({ due: 1, attempts: [{ ...dueAttempt, providerTransferRef: 'fk_tr_1' }] }),
      'pay.ApplyPayoutResult': ok({ status: 'paid' }),
    });
    const r = await pollPayouts(rt, CORRELATION);
    expect(r.applied).toBe(1);
    expect(calls.at(-1)?.name).toBe('pay.ApplyPayoutResult');
    expect((calls.at(-1)?.input as { to: string }).to).toBe('paid');
  });
});

describe('pay.sync_payee_status', () => {
  test('each method still in setup is refreshed from the provider', async () => {
    const { rt, calls } = runtime({
      'pay.ListPayeesToSync': ok({ due: 1, methods: [{ payoutMethodId: METHOD, providerAccountId: ACCOUNT, providerPayeeRef: 'fake_payee' }] }),
      'pay.ApplyPayeeStatus': ok({ payoutMethodId: METHOD, status: 'ready' }),
    });
    const r = await syncPayeeStatus(rt, CORRELATION);
    expect(r.applied).toBe(1);
    expect((calls.at(-1)?.input as { providerStatus: string }).providerStatus).toBe('ready');
  });
});

describe('pay.snapshot_fx_rates', () => {
  test('no pairs to convert means no call to the ECB', async () => {
    const { rt, calls } = runtime({ 'pay.ListFxPairsToSnapshot': ok({ due: 0, pairs: [] }) });
    const r = await snapshotFxRates(rt, CORRELATION);
    expect(r.attempted).toBe(0);
    expect(calls.map((c) => c.name)).toEqual(['pay.ListFxPairsToSnapshot']);
  });

  test('the fetched rates are stored under the fetch instant the source gave', async () => {
    const rates = [{ base: 'GBP', quote: 'EUR', rate: '1.1823', fetchedAt: '2026-10-09T16:00:00.000Z' }];
    const { rt, calls } = runtime({
      'pay.ListFxPairsToSnapshot': ok({ due: 1, pairs: [{ base: 'GBP', quote: 'EUR' }] }),
      'pay.SnapshotFxRates': ok({ inserted: 1 }),
    }, { rates });
    const r = await snapshotFxRates(rt, CORRELATION);
    expect(r.applied).toBe(1);
    expect((calls.at(-1)?.input as { fetchedAt: string }).fetchedAt).toBe('2026-10-09T16:00:00.000Z');
  });

  test('a source that answers nothing is unreachable, and stores no rate', async () => {
    const { rt, calls } = runtime({ 'pay.ListFxPairsToSnapshot': ok({ due: 1, pairs: [{ base: 'GBP', quote: 'EUR' }] }) });
    const r = await snapshotFxRates(rt, CORRELATION);
    expect(r.unreachable).toBe(1);
    expect(calls.map((c) => c.name)).toEqual(['pay.ListFxPairsToSnapshot']);
  });
});
