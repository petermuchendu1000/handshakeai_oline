/**
 * The two-phase release (26 §4.4 step 2, ADR-0032). These rules are the ones that decide whether a deploy that
 * half-applied its catalogues can be told apart from one that applied none.
 */
import { describe, expect, test } from 'vitest';
import { fail, ok, type ErrorCode } from '@pantheons/kernel';
import { runReleasePreflight, runReleaseSync, type ReleaseStep } from '../../src/flows/release';

const base = { release: 'abc1234', environment: 'production' as const };
const good = (name: string, log?: string[]): ReleaseStep => ({
  name,
  run: async () => {
    log?.push(name);
    return ok({ name });
  },
});
const bad = (name: string, code: ErrorCode, log?: string[]): ReleaseStep => ({
  name,
  run: async () => {
    log?.push(name);
    return fail({ code, category: 'precondition' });
  },
});

describe('release sync', () => {
  test('every catalogue is applied, in the order it was bound', async () => {
    const log: string[] = [];
    const steps = ['platform.SyncSchedules', 'comms.SyncCatalogue', 'support.SyncContactRoutes'].map((n) => good(n, log));
    const out = await runReleaseSync({ ...base, steps });
    expect(out.allPassed).toBe(true);
    expect(out.appliedCount).toBe(3);
    expect(log).toEqual(['platform.SyncSchedules', 'comms.SyncCatalogue', 'support.SyncContactRoutes']);
    expect(out.steps.every((s) => s.outcome === 'applied')).toBe(true);
  });

  test('a failure stops the sync and the rest are reported skipped, never passed over', async () => {
    const log: string[] = [];
    const steps = [
      good('platform.SyncSchedules', log),
      bad('comms.SyncCatalogue', 'COMMS.LINT_FAILED', log),
      good('support.SyncContactRoutes', log),
    ];
    const out = await runReleaseSync({ ...base, steps });
    expect(out.allPassed).toBe(false);
    expect(out.failedStep).toBe('comms.SyncCatalogue');
    // The deploy log names a cause rather than "release sync failed".
    expect(out.errorCode).toBe('COMMS.LINT_FAILED');
    // The third step never ran, and says so.
    expect(log).toEqual(['platform.SyncSchedules', 'comms.SyncCatalogue']);
    expect(out.steps.map((s) => s.outcome)).toEqual(['applied', 'failed', 'skipped']);
  });

  test('a step that throws is a failure with a cause, not a crashed deploy', async () => {
    const steps: ReleaseStep[] = [{ name: 'content.SyncRegistry', run: async () => { throw new Error('connection reset'); } }];
    const out = await runReleaseSync({ ...base, steps });
    expect(out.allPassed).toBe(false);
    expect(out.errorCode).toBe('PLATFORM.DEPENDENCY_UNAVAILABLE');
    expect(out.steps[0]?.detail).toContain('connection reset');
  });

  test('no catalogues bound is a FAILURE, not a pass', async () => {
    // The same distinction the composite heartbeat got wrong earlier in this build: a check that cannot tell
    // "nothing to do" from "all well" actively reassures. A release that binds no catalogue is exactly how a
    // deploy with no notification templates, no contact routes and no schedules reached production.
    for (const phase of [runReleasePreflight, runReleaseSync]) {
      const out = await phase({ ...base, steps: [] });
      expect(out.allPassed).toBe(false);
      expect(out.failedStep).toBe('catalogues:none_bound');
    }
  });

  test('preflight is the same order and the same stop rule, before anything is applied', async () => {
    const log: string[] = [];
    const out = await runReleasePreflight({ ...base, steps: [good('a', log), bad('b', 'CONTENT.REGISTRY_INVALID', log), good('c', log)] });
    expect(out.phase).toBe('preflight');
    expect(out.failedStep).toBe('b');
    expect(out.errorCode).toBe('CONTENT.REGISTRY_INVALID');
    expect(log).toEqual(['a', 'b']);
  });
});
