/**
 * `resolveJob` (apps/web/src/server/job-dispatch.ts): the one answer to "how does this job run", for both doors.
 *
 * The case this file exists for: a job declared `kind: 'workflow'` whose module registers no flow is REFUSED
 * (`workflow_flow_missing` → `PLATFORM.DEPENDENCY_UNAVAILABLE`), so while a flow is missing the job is not slow or
 * degraded — it is dead. `staffing.issue_ending_notices` and `standing.anchor_chain_day` were both in that state
 * and both commitment-critical: no ending notice reached a practitioner (C2's notice period) and no Decision
 * Record chain day was anchored (C6, C21). These tests fail the moment either flow is unbound again.
 */
import { appError, fail, ok } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { flattenResult, jobDeclarations, jobFlowOutcome, resolveJob } from '@/server/job-dispatch';

/** Every `kind: 'workflow'` declaration must resolve to a flow; the refusal is the dead state, not a fallback. */
const COMMITMENT_CRITICAL_WORKFLOWS = ['staffing.issue_ending_notices', 'standing.anchor_chain_day', 'platform.execute_retention'] as const;

describe('resolveJob', () => {
  for (const jobName of COMMITMENT_CRITICAL_WORKFLOWS) {
    test(`${jobName} runs its flow rather than being refused`, () => {
      const resolved = resolveJob(jobName);
      expect(resolved.path).toBe('workflow');
      if (resolved.path === 'workflow') {
        expect(typeof resolved.run).toBe('function');
        // The declaration is still the module's: the flow supplies what it promised, it does not redeclare it.
        expect(resolved.declaration?.kind).toBe('workflow');
        expect(resolved.declaration?.isCommitmentCritical).toBe(true);
      }
    });
  }

  test('no declared workflow is left without a flow', () => {
    const unbound = jobDeclarations()
      .filter((d) => d.kind === 'workflow')
      .map((d) => d.jobName)
      .filter((jobName) => resolveJob(jobName).path === 'refuse');
    expect(unbound).toEqual([]);
  });

  test('the two flows keep the cron, runtime budget and criticality their declarations already promised', () => {
    const byName = new Map(jobDeclarations().map((d) => [d.jobName, d]));
    expect(byName.get('staffing.issue_ending_notices')).toMatchObject({ cron: '*/10 * * * *', kind: 'workflow', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all' });
    expect(byName.get('standing.anchor_chain_day')).toMatchObject({ cron: '35 0,6,12,18 * * *', kind: 'workflow', maxRuntimeSeconds: 300, isCommitmentCritical: true, environmentScope: 'production' });
  });

  test('a job this release does not carry is still refused as not_declared', () => {
    expect(resolveJob('staffing.not_a_job')).toEqual({ path: 'refuse', reason: 'not_declared' });
  });

  test('a declared short job with no flow is still the plain command, inside one transaction', () => {
    const resolved = resolveJob('staffing.end_placements');
    expect(resolved.path).toBe('command');
  });
});

/**
 * `/api/dispatch` holds the crons and reads `errorCode` off the object a flow returns; it does not unwrap a
 * kernel `Result`. A Result-returning flow therefore has to be flattened before it reaches either door, or a
 * failed run is stored as `succeeded` — the same false green the header of job-dispatch.ts was written about.
 */
describe('flattenResult', () => {
  test('a successful run keeps its summary and says there was no error', async () => {
    const flow = flattenResult(async () => ok({ requested: 2, anchored: ['2026-10-01'] }));
    await expect(flow('c-1')).resolves.toEqual({ requested: 2, anchored: ['2026-10-01'], errorCode: null });
  });

  test('a failed run carries the cause AND what the pass managed before it', async () => {
    const flow = flattenResult(async () => fail({ code: 'STANDING.CONFLICT', category: 'conflict', details: { anchored: ['2026-10-02'], unrecorded: ['2026-10-01'] } }));
    const output = (await flow('c-2')) as Record<string, unknown>;
    expect(output).toMatchObject({ errorCode: 'STANDING.CONFLICT', anchored: ['2026-10-02'], unrecorded: ['2026-10-01'] });
    expect(String(output['refCode'])).toMatch(/^ERR-/);
  });

  test('a details key can never overwrite the cause', async () => {
    const error = appError({ code: 'STANDING.CONFLICT', category: 'conflict', details: { errorCode: 'STANDING.NOT_FOUND' } });
    const flow = flattenResult(async () => ({ ok: false, error }) as const);
    await expect(flow('c-3')).resolves.toMatchObject({ errorCode: 'STANDING.CONFLICT' });
  });
});

/**
 * The asymmetry that made `POST /api/dispatch` store a failed flow as `succeeded`. Both doors now read a flow's
 * return value through `jobFlowOutcome`, so these cases hold for the minute tick as well as for `/api/jobs/<job>`.
 */
describe('jobFlowOutcome', () => {
  const UNAVAILABLE = 'PLATFORM.DEPENDENCY_UNAVAILABLE';

  test('a kernel Result failure fails the run — the case the dispatch door used to report as a success', () => {
    const outcome = jobFlowOutcome({ ok: false, error: { code: 'COMMS.PROVIDER_UNAVAILABLE' } }, UNAVAILABLE);
    expect(outcome.failure).toBe('COMMS.PROVIDER_UNAVAILABLE');
    // The old dispatch reading: `errorCode` off the object. A Result carries none, which is exactly the defect.
    expect((({ ok: false, error: { code: 'COMMS.PROVIDER_UNAVAILABLE' } }) as { errorCode?: string }).errorCode).toBeUndefined();
  });

  test('a Result failure with no code still fails, with the door unavailable code', () => {
    expect(jobFlowOutcome({ ok: false, error: {} }, UNAVAILABLE).failure).toBe(UNAVAILABLE);
    expect(jobFlowOutcome({ ok: false }, UNAVAILABLE).failure).toBe(UNAVAILABLE);
  });

  test('a successful Result stores its value and nothing else', () => {
    expect(jobFlowOutcome({ ok: true, value: { sent: 3 } }, UNAVAILABLE)).toEqual({ output: { sent: 3 }, failure: null });
    expect(jobFlowOutcome({ ok: true }, UNAVAILABLE)).toEqual({ output: {}, failure: null });
  });

  test('a plain summary that reports its own errorCode fails the run (the release phases)', () => {
    expect(jobFlowOutcome({ allPassed: false, errorCode: 'PLATFORM.RELEASE_INCOMPLETE' }, UNAVAILABLE)).toEqual({
      output: { allPassed: false, errorCode: 'PLATFORM.RELEASE_INCOMPLETE' },
      failure: 'PLATFORM.RELEASE_INCOMPLETE',
    });
  });

  test('a plain summary with no errorCode succeeds, and null or undefined is not a failure', () => {
    expect(jobFlowOutcome({ swept: 0 }, UNAVAILABLE)).toEqual({ output: { swept: 0 }, failure: null });
    expect(jobFlowOutcome({ errorCode: null }, UNAVAILABLE).failure).toBeNull();
    expect(jobFlowOutcome(undefined, UNAVAILABLE)).toEqual({ output: {}, failure: null });
  });

  test('a flattened Result passes through unchanged, so flattenResult and the door agree', () => {
    const flattened = { anchored: [], unrecorded: ['2026-10-01'], refCode: 'r', errorCode: 'STANDING.CONFLICT' };
    expect(jobFlowOutcome(flattened, UNAVAILABLE).failure).toBe('STANDING.CONFLICT');
  });
});
