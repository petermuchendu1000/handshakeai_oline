import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineCommand, defineEvent, executeCommand, formatTypedId, hasStaffRole, ok, typedId } from '../src/index';
import { CORRELATION, USER, fakeEnvironment } from './helpers';

const RUN = formatTypedId('run', USER);

const payRunApproved = defineEvent({
  type: 'pay.pay_run.approved',
  orderingKey: 'pay_run_id',
  payload: z.object({ pay_run_id: typedId('run') }).loose(),
});
const foreignEvent = defineEvent({ type: 'labs.project.opened', orderingKey: 'project_id', payload: z.object({}).loose() });

const approvePayRun = defineCommand({
  name: 'pay.ApprovePayRun',
  input: z.object({ payRunId: typedId('run') }),
  consequential: true,
  reasonFamily: 'PAY-RUN',
  commitments: ['C5'],
  authorize: (actor) => hasStaffRole(actor, 'finance_approver'),
  handler: async (ctx, input) => {
    await ctx.asWriter('pay', async () => undefined);
    const dr = await ctx.recordDecision({
      action: 'PAY-RUN/approve',
      reasonCode: 'PAY-RUN/approve',
      reasoning: 'Exceptions resolved and preparer differs from approver.',
      subject: { type: 'pay_run', id: input.payRunId },
      commitments: ['C5'],
    });
    if (!dr.ok) return dr;
    const emitted = await ctx.emit(payRunApproved, { pay_run_id: input.payRunId }, { aggregateId: input.payRunId });
    if (!emitted.ok) return emitted;
    return ok({ payRunId: input.payRunId });
  },
});

describe('defineCommand / executeCommand (00 §10, §12.1)', () => {
  test('a consequential command records a DR and its events carry the DR id', async () => {
    const { env, emitted, decisions, writes } = fakeEnvironment();
    const result = await executeCommand(approvePayRun, env, { payRunId: RUN });
    expect(result).toEqual({ ok: true, value: { payRunId: RUN } });
    expect(decisions).toHaveLength(1);
    expect(writes).toEqual(['writer_pay']);
    expect(emitted[0]?.decision_record_id).toBe(formatTypedId('dcr', USER));
    expect(emitted[0]?.correlation_id).toBe(CORRELATION);
    expect(emitted[0]?.aggregate).toEqual({ type: 'pay_run', id: RUN });
  });

  test('invalid input is a validation error in the module namespace, without input values', async () => {
    const { env } = fakeEnvironment();
    const result = await executeCommand(approvePayRun, env, { payRunId: 'stm_01J9Z3K5QH8N4V2T7XW6YB0CDE' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PAY.INPUT_INVALID');
      expect(JSON.stringify(result.error.details)).not.toContain('stm_');
    }
  });

  test('authorisation failure is forbidden (or unauthenticated for anonymous actors)', async () => {
    const { env } = fakeEnvironment({ kind: 'anonymous', userId: null, correlationId: CORRELATION, locale: 'en', timeZone: 'UTC' });
    const result = await executeCommand(approvePayRun, env, { payRunId: RUN });
    expect(!result.ok && result.error.code).toBe('PAY.UNAUTHENTICATED');
  });

  test('a consequential command that succeeds without a Decision Record fails closed', async () => {
    const sloppy = defineCommand({
      name: 'pay.ReleaseHold',
      input: z.object({}),
      consequential: true,
      reasonFamily: 'PAY-HOLD',
      authorize: () => true,
      handler: async () => ok(undefined),
    });
    const { env } = fakeEnvironment();
    const result = await executeCommand(sloppy, env, {});
    expect(!result.ok && result.error.code).toBe('PAY.DECISION_RECORD_MISSING');
  });

  test('a command writes only through its own writer role and emits only its own events', async () => {
    const writesOther = defineCommand({
      name: 'pay.Bad',
      input: z.object({}),
      consequential: false,
      authorize: () => true,
      handler: async (ctx) => {
        await ctx.asWriter('labs', async () => undefined);
        return ok(undefined);
      },
    });
    const emitsOther = defineCommand({
      name: 'pay.Bad2',
      input: z.object({}),
      consequential: false,
      authorize: () => true,
      handler: async (ctx) => ctx.emit(foreignEvent, {}, { aggregateId: RUN }),
    });
    const { env } = fakeEnvironment();
    await expect(executeCommand(writesOther, env, {})).rejects.toThrow(/writer_pay/);
    const result = await executeCommand(emitsOther, env, {});
    expect(!result.ok && result.error.code).toBe('PAY.EVENT_PRODUCER_MISMATCH');
  });

  test('names and reason families are validated at definition time', () => {
    expect(() => defineCommand({ name: 'nope.Do', input: z.object({}), consequential: false, authorize: () => true, handler: async () => ok(1) })).toThrow();
    expect(() =>
      defineCommand({ name: 'pay.Do', input: z.object({}), consequential: true, reasonFamily: 'lower', authorize: () => true, handler: async () => ok(1) }),
    ).toThrow();
  });
});
