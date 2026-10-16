import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineCommand, defineEvent, defineJob, executeCommand, formatTypedId, hasStaffRole, isSystem, ok, systemActor, typedId } from '../src/index';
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

  test('a consequential command may DECLARE that this run decided nothing, and then succeeds', async () => {
    // The sweep case: an empty set means nothing was written and nothing was decided, so no Decision Record is
    // owed. `iam.LapseUnconfirmedReviewItems` returned `ok` in silence and was refused on every idle tick.
    const sweep = defineCommand({
      name: 'pay.ReleaseHold',
      input: z.object({}),
      consequential: true,
      reasonFamily: 'PAY-HOLD',
      authorize: () => true,
      handler: async (ctx) => {
        ctx.noDecisionOwed('nothing was due, so nothing was released');
        return ok(undefined);
      },
    });
    const { env } = fakeEnvironment();
    const declared = await executeCommand(sweep, env, {});
    expect(declared.ok).toBe(true);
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

  test('a driver error that escapes the handler comes back as a Result, never as a thrown PostgresError', async () => {
    // Reproduces the defect class behind `permission denied for table vetting.score_band_schemes`: a `select … for
    // update` taken in the actor's base role threw a raw PostgresError straight out of the command, so the request
    // had no Result at all and the real cause never reached the error catalogue.
    const denied = defineCommand({
      name: 'pay.Denied',
      input: z.object({}),
      consequential: false,
      authorize: () => true,
      handler: async () => {
        throw Object.assign(new Error('permission denied for table pay.pay_runs'), { code: '42501' });
      },
    });
    const bug = defineCommand({
      name: 'pay.Bug',
      input: z.object({}),
      consequential: false,
      authorize: () => true,
      handler: async () => {
        throw new TypeError('x is not a function');
      },
    });
    const { env } = fakeEnvironment();
    const result = await executeCommand(denied, env, {});
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.code).toBe('PAY.INTERNAL');
    expect(!result.ok && result.error.category).toBe('internal');
    expect(!result.ok && (result.error.details as { sqlstate?: string })?.sqlstate).toBe('42501');
    // A broken constraint must name the constraint and the relation, or the real cause never reaches the caller.
    const violated = defineCommand({
      name: 'pay.Violated',
      input: z.object({}),
      consequential: false,
      authorize: () => true,
      handler: async () => {
        throw Object.assign(new Error('violates check constraint'), {
          code: '23514', constraint_name: 'ck_decision_records__subject_type', table_name: 'decision_records', schema_name: 'standing',
          detail: 'Failing row contains (… personal data …)',
        });
      },
    });
    const broken = await executeCommand(violated, env, {});
    expect(!broken.ok && broken.error.details).toMatchObject({ sqlstate: '23514', constraint: 'ck_decision_records__subject_type', relation: 'standing.decision_records' });
    expect(JSON.stringify(broken.ok ? {} : broken.error)).not.toContain('personal data');
    // A programming error has no SQLSTATE and still surfaces as a crash, so bugs are not quietly swallowed.
    await expect(executeCommand(bug, env, {})).rejects.toThrow(/not a function/);
  });

  test('ctx.recordAudit writes as the writer role inside asWriter, with the actor and correlation id filled in', async () => {
    const audited = defineCommand({
      name: 'pay.Audited',
      input: z.object({ id: z.uuid() }),
      consequential: false,
      authorize: () => true,
      handler: async (ctx, input) => {
        await ctx.asWriter('pay', async () => {
          await ctx.recordAudit({ action: 'edit', objectType: 'pay_run', objectId: input.id, details: { step: 1 } });
        });
        await ctx.recordAudit({ action: 'login', objectType: 'session', objectId: null, actorKind: 'practitioner', actorUserId: input.id });
        return ok(undefined);
      },
    });
    const { env, audits } = fakeEnvironment();
    expect((await executeCommand(audited, env, { id: USER })).ok).toBe(true);
    expect(audits[0]).toEqual({
      role: 'writer_pay',
      record: { action: 'edit', objectType: 'pay_run', objectId: USER, details: { step: 1 }, correlationId: CORRELATION, actorKind: 'staff', actorUserId: USER, actorJob: null, actorApiKeyId: null },
    });
    expect(audits[1]?.role).toBe('authenticated');
    expect(audits[1]?.record).toMatchObject({ actorKind: 'practitioner', actorUserId: USER });
  });

  test('defineJob types the input against its command and fences the module', () => {
    const job = defineCommand({
      name: 'pay.SweepThings',
      input: z.object({ batchSize: z.number().int().default(10) }),
      consequential: false,
      authorize: (actor) => isSystem(actor, 'pay.sweep_things'),
      handler: async () => ok(undefined),
    });
    const base = { cron: '*/5 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all' } as const;
    const declared = defineJob({ ...base, jobName: 'pay.sweep_things', command: job, input: () => ({}) });
    expect(declared.command.name).toBe('pay.SweepThings');
    expect(declared.input({ runId: USER, payload: {} })).toEqual({});
    expect(job.authorize(systemActor('pay.sweep_things', CORRELATION), { batchSize: 1 })).toBe(true);
    expect(() => defineJob({ ...base, jobName: 'labs.sweep_things', command: job, input: () => ({}) })).toThrow(/own module/);
  });

  test('names and reason families are validated at definition time', () => {
    expect(() => defineCommand({ name: 'nope.Do', input: z.object({}), consequential: false, authorize: () => true, handler: async () => ok(1) })).toThrow();
    expect(() =>
      defineCommand({ name: 'pay.Do', input: z.object({}), consequential: true, reasonFamily: 'lower', authorize: () => true, handler: async () => ok(1) }),
    ).toThrow();
  });
});
