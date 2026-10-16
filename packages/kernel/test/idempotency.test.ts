/**
 * `executeCommand`'s idempotency claim (26 §4.9 item 3, §3.3; ADR-0042).
 *
 * Eleven commands declared `idempotencyKey` and never referenced it again, so these assertions are the ones that
 * were missing: that a declared key is claimed at all, that it is claimed under the writer role the grants
 * require, that a replay does not re-run the handler, that a reused key is refused, and that an environment with
 * no store refuses the command rather than running it unguarded.
 */
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { declaresIdempotencyKey, defineCommand, executeCommand, idempotencyKeySchema, ok } from '../src/index';
import { fakeEnvironment, staffActor } from './helpers';

const KEY = 'retry-key-0001';

function counting(spec?: { idempotency?: 'kernel' | 'handler'; key?: z.ZodType }) {
  let runs = 0;
  const command = defineCommand({
    name: 'pay.TestRetryable',
    input: z.object({ amount: z.number(), idempotencyKey: spec?.key ?? idempotencyKeySchema() }),
    output: z.object({ runs: z.number(), amount: z.number() }),
    consequential: false,
    ...(spec?.idempotency ? { idempotency: spec.idempotency } : {}),
    authorize: () => true,
    handler: async (_ctx, input) => {
      runs += 1;
      return ok({ runs, amount: input.amount });
    },
  });
  return { command, runs: () => runs };
}

describe('executeCommand claims a declared idempotency key (26 §4.9 item 3)', () => {
  test('a declared key is claimed before the handler and completed after, as the writer role', async () => {
    const { command } = counting();
    const { env, idempotencyCalls } = fakeEnvironment(staffActor);

    const result = await executeCommand(command, env, { amount: 10, idempotencyKey: KEY });
    expect(result.ok).toBe(true);

    expect(idempotencyCalls.map((c) => c.call)).toEqual(['claim', 'complete']);
    // EXECUTE on platform.claim_idempotency_key is granted to the writer_<schema> roles only, never to
    // `authenticated`, so a claim taken in the actor's base role would be `permission denied`.
    expect(idempotencyCalls.every((c) => c.role === 'writer_pay')).toBe(true);
    expect(idempotencyCalls.every((c) => c.command === 'pay.TestRetryable' && c.key === KEY)).toBe(true);
  });

  test('the same key and the same request replays the stored response without re-running the handler', async () => {
    const { command, runs } = counting();
    const { env } = fakeEnvironment(staffActor);
    const input = { amount: 10, idempotencyKey: KEY };

    const first = await executeCommand(command, env, input);
    const second = await executeCommand(command, env, input);

    expect(first.ok && second.ok).toBe(true);
    expect(runs()).toBe(1);
    // The replay is the first caller's answer, not a second run's.
    if (first.ok && second.ok) expect(second.value).toEqual(first.value);
  });

  test('the same key with a DIFFERENT request is refused and the handler never runs (PLT-24)', async () => {
    const { command, runs } = counting();
    const { env } = fakeEnvironment(staffActor);

    const first = await executeCommand(command, env, { amount: 10, idempotencyKey: KEY });
    expect(first.ok).toBe(true);
    const changed = await executeCommand(command, env, { amount: 99, idempotencyKey: KEY });

    expect(changed.ok).toBe(false);
    // The refusal arrives as a named Result, not as a thrown PostgresError: a raised claim aborts the
    // transaction, so it travels as `IdempotencyRefused` and is converted back here.
    if (!changed.ok) expect(changed.error.code).toBe('PLATFORM.IDEMPOTENCY_KEY_REUSED');
    expect(runs()).toBe(1);
  });

  test('a command with no key in its input is never claimed', async () => {
    const noKey = defineCommand({
      name: 'pay.TestNotRetryable',
      input: z.object({ amount: z.number() }),
      consequential: false,
      authorize: () => true,
      handler: async () => ok({ done: true }),
    });
    const { env, idempotencyCalls } = fakeEnvironment(staffActor);

    expect(await executeCommand(noKey, env, { amount: 1 })).toEqual(ok({ done: true }));
    expect(idempotencyCalls).toEqual([]);
    expect(noKey.declaresIdempotencyKey).toBe(false);
  });

  test('an OPTIONAL key that the caller omits is not claimed', async () => {
    const optional = defineCommand({
      name: 'pay.TestOptionalKey',
      input: z.object({ amount: z.number(), idempotencyKey: idempotencyKeySchema().optional() }),
      consequential: false,
      authorize: () => true,
      handler: async () => ok({ done: true }),
    });
    const { env, idempotencyCalls } = fakeEnvironment(staffActor);

    await executeCommand(optional, env, { amount: 1 });
    expect(idempotencyCalls).toEqual([]);
    expect(optional.declaresIdempotencyKey).toBe(true);
  });

  test("a command marked idempotency: 'handler' keeps its own natural key and is not claimed", async () => {
    const { command, runs } = counting({ idempotency: 'handler' });
    const { env, idempotencyCalls } = fakeEnvironment(staffActor);

    await executeCommand(command, env, { amount: 10, idempotencyKey: KEY });
    await executeCommand(command, env, { amount: 10, idempotencyKey: KEY });

    expect(idempotencyCalls).toEqual([]);
    // Nothing stops the second run here; that is the point of the opt-out, and why the list of commands allowed
    // to say it is closed (`apps/web/test/idempotency-declared.test.ts`).
    expect(runs()).toBe(2);
  });

  /**
   * The fail-closed path. `CommandEnvironment.idempotency` is optional so that adding the port does not break
   * every environment builder in the repo, but an absent store must not mean "run without the guard" — that is
   * the original defect. It refuses, and names why.
   */
  test('an environment with no store refuses a command that carries a key, rather than running it unguarded', async () => {
    const { command, runs } = counting();
    const { env } = fakeEnvironment(staffActor);
    const { idempotency: _dropped, ...withoutStore } = env;

    const result = await executeCommand(command, withoutStore, { amount: 10, idempotencyKey: KEY });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PAY.INTERNAL');
      expect(result.error.details).toMatchObject({ reason: 'idempotency_store_not_wired' });
    }
    expect(runs()).toBe(0);
  });

  test('an environment with no store still runs a command that carries no key', async () => {
    const { command } = counting();
    const { env } = fakeEnvironment(staffActor);
    const { idempotency: _dropped, ...withoutStore } = env;

    const optionalKey = defineCommand({
      name: 'pay.TestOptionalKey2',
      input: z.object({ amount: z.number(), idempotencyKey: idempotencyKeySchema().optional() }),
      consequential: false,
      authorize: () => true,
      handler: async () => ok({ done: true }),
    });
    expect(await executeCommand(optionalKey, withoutStore, { amount: 1 })).toEqual(ok({ done: true }));
    void command;
  });
});

describe('the declared key format (26 §2.2)', () => {
  test('idempotencyKeySchema mirrors ck_idempotency_keys__key exactly', () => {
    const schema = idempotencyKeySchema();
    expect(schema.safeParse('x'.repeat(7)).success).toBe(false);
    expect(schema.safeParse('x'.repeat(8)).success).toBe(true);
    expect(schema.safeParse('x'.repeat(255)).success).toBe(true);
    expect(schema.safeParse('x'.repeat(256)).success).toBe(false);
    // Text, not uuid: the lab API's `Idempotency-Key` header is a client-chosen opaque string.
    expect(schema.safeParse('seed-approve-1-run-42').success).toBe(true);
    expect(schema.safeParse(crypto.randomUUID()).success).toBe(true);
  });

  /** The walk `defineCommand` uses must see a key through the wrappers real commands actually use. */
  test('declaresIdempotencyKey sees a key through refine, optional and default', () => {
    expect(declaresIdempotencyKey(z.object({ a: z.number() }))).toBe(false);
    expect(declaresIdempotencyKey(z.object({ idempotencyKey: idempotencyKeySchema() }))).toBe(true);
    expect(declaresIdempotencyKey(z.object({ idempotencyKey: idempotencyKeySchema().optional() }))).toBe(true);
    expect(declaresIdempotencyKey(z.object({ idempotencyKey: z.string().default('xxxxxxxx') }))).toBe(true);
    // `work.ImportItems` is the `.refine()` case; a walk that stopped at the pipe would have reported false.
    expect(declaresIdempotencyKey(z.object({ idempotencyKey: idempotencyKeySchema(), f: z.string().nullable() }).refine(() => true))).toBe(true);
  });
});
