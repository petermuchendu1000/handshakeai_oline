import { describe, expect, it } from 'vitest';
import {
  buildResultsFile,
  checkResultsFile,
  mergeOutcome,
  mergeResults,
  normaliseTestId,
  parsePlaywright,
  parseTap,
  parseVitest,
  splitByRegistered,
  testIdOf,
} from '../src/enforcement.ts';

const SHA = 'b'.repeat(40);
const RUN_AT = '2026-10-16T09:00:00.000Z';

describe('test ids (33 §7.2)', () => {
  it('reads the id a title starts with, and ignores one mentioned mid-sentence', () => {
    expect(testIdOf('pay.c5.pay_independent_of_invoice refuses a negative adjustment')).toBe('pay.c5.pay_independent_of_invoice');
    expect(testIdOf('refuses what pay.c5.pay_independent_of_invoice allows')).toBeNull();
  });

  it('stops at the colon a pgTAP description uses before its detail', () => {
    expect(testIdOf('platform.outbox_atomic_with_state: one transaction')).toBe('platform.outbox_atomic_with_state');
  });

  it('normalises the seven legacy prefixes and nothing else', () => {
    expect(normaliseTestId('plt_outbox_atomic_with_state')).toBe('platform.outbox_atomic_with_state');
    expect(normaliseTestId('prf_c4_unverifiable_requires_human')).toBe('profile.c4_unverifiable_requires_human');
    expect(normaliseTestId('wrk_queue_counts')).toBe('work.queue_counts');
    expect(normaliseTestId('pay.c5.already_canonical')).toBe('pay.c5.already_canonical');
    expect(normaliseTestId('qual_something')).toBe('qual_something');
  });

  it('refuses an owner that is not one of the 17 schemas plus sec and e2e', () => {
    expect(testIdOf('billing.c5.something')).toBeNull();
    expect(testIdOf('sec.rls_denies_anon')).toBe('sec.rls_denies_anon');
    expect(testIdOf('e2e.j1_apply_to_first_brief')).toBe('e2e.j1_apply_to_first_brief');
  });

  it('refuses an id with no segment after the owner, or with upper case', () => {
    expect(testIdOf('platform')).toBeNull();
    expect(testIdOf('platform.OutboxAtomic')).toBeNull();
  });
});

describe('vitest json', () => {
  const report = {
    testResults: [
      {
        assertionResults: [
          { ancestorTitles: ['pay.c5.pay_independent_of_invoice'], title: 'refuses', status: 'passed' },
          { ancestorTitles: ['pay.c5.pay_independent_of_invoice'], title: 'allows', status: 'failed' },
          { ancestorTitles: ['a describe with no id'], title: 'work.outage_auto_credit credits', status: 'skipped' },
          { ancestorTitles: [], title: 'an ordinary unit test', status: 'passed' },
          { ancestorTitles: [], title: 'ledger.freeze_reproducible', status: 'weird' },
        ],
      },
    ],
  };

  it('takes the id from the describe or the test title and ignores tests that carry none', () => {
    expect(parseVitest(report)).toEqual([
      { testName: 'pay.c5.pay_independent_of_invoice', outcome: 'pass' },
      { testName: 'pay.c5.pay_independent_of_invoice', outcome: 'fail' },
      { testName: 'work.outage_auto_credit', outcome: 'skipped' },
      { testName: 'ledger.freeze_reproducible', outcome: 'error' },
    ]);
  });

  it('prefers the test title id over the describe id, because it is the more specific one', () => {
    const nested = { testResults: [{ assertionResults: [{ ancestorTitles: ['pay.c5.outer'], title: 'pay.c5.inner does it', status: 'passed' }] }] };
    expect(parseVitest(nested)).toEqual([{ testName: 'pay.c5.inner', outcome: 'pass' }]);
  });

  it('reads nothing out of an empty or unexpected report instead of throwing', () => {
    expect(parseVitest(null)).toEqual([]);
    expect(parseVitest({})).toEqual([]);
  });
});

describe('pgTAP tap', () => {
  const tap = [
    '# Subtest: platform/outbox.test.sql',
    'ok 1 - platform.outbox_atomic_with_state: appends in one transaction',
    'not ok 2 - standing.chain_verifies',
    'ok 3 - support.routes_have_clock_definitions # SKIP no routes seeded',
    'ok 4 - an assertion with no test id',
    '1..4',
  ].join('\n');

  it('reads ok, not ok and a SKIP directive', () => {
    expect(parseTap(tap)).toEqual([
      { testName: 'platform.outbox_atomic_with_state', outcome: 'pass' },
      { testName: 'standing.chain_verifies', outcome: 'fail' },
      { testName: 'support.routes_have_clock_definitions', outcome: 'skipped' },
    ]);
  });

  it('does not read a plan line or a comment as a result', () => {
    expect(parseTap('1..3\n# ok 1 - platform.not_a_result\n')).toEqual([]);
  });
});

describe('playwright json', () => {
  const report = {
    suites: [
      {
        title: 'smoke.spec.ts',
        specs: [{ title: 'e2e.j1_apply_to_first_brief', tests: [{ status: 'expected' }] }],
        suites: [
          {
            title: 'e2e.handoff_04',
            specs: [
              { title: 'passes the brief on', tests: [{ status: 'unexpected' }] },
              { title: 'retries', tests: [{ status: 'flaky' }] },
            ],
          },
        ],
      },
    ],
  };

  it('walks nested suites and takes the id from the nearest title that carries one', () => {
    expect(parsePlaywright(report)).toEqual([
      { testName: 'e2e.j1_apply_to_first_brief', outcome: 'pass' },
      { testName: 'e2e.handoff_04', outcome: 'fail' },
      { testName: 'e2e.handoff_04', outcome: 'fail' },
    ]);
  });
});

describe('merging', () => {
  it('takes the worst outcome, so one failing case fails the control', () => {
    expect(mergeOutcome('pass', 'fail')).toBe('fail');
    expect(mergeOutcome('error', 'pass')).toBe('error');
    expect(mergeOutcome('skipped', 'pass')).toBe('skipped');
    expect(mergeOutcome('fail', 'error')).toBe('fail');
  });

  it('writes one sorted row per test id', () => {
    expect(
      mergeResults([
        { testName: 'pay.c5.x', outcome: 'pass' },
        { testName: 'iam.a', outcome: 'pass' },
        { testName: 'pay.c5.x', outcome: 'fail' },
      ]),
    ).toEqual([
      { testName: 'iam.a', outcome: 'pass' },
      { testName: 'pay.c5.x', outcome: 'fail' },
    ]);
  });
});

describe('the results file (ops.RecordEnforcementTests.input)', () => {
  it('merges all three sources and defaults environment to ci', () => {
    const file = buildResultsFile({
      commitSha: SHA,
      runAt: RUN_AT,
      vitest: { testResults: [{ assertionResults: [{ ancestorTitles: ['pay.c5.x'], title: 'a', status: 'passed' }] }] },
      tap: 'ok 1 - platform.b\n',
      playwright: { suites: [{ title: 'e2e.c', specs: [{ title: 'runs', tests: [{ status: 'skipped' }] }] }] },
    });
    expect(file).toEqual({
      commitSha: SHA,
      environment: 'ci',
      runAt: RUN_AT,
      results: [
        { testName: 'e2e.c', outcome: 'skipped' },
        { testName: 'pay.c5.x', outcome: 'pass' },
        { testName: 'platform.b', outcome: 'pass' },
      ],
    });
    expect(checkResultsFile(file)).toEqual([]);
  });

  it('omits ciRunUrl rather than writing one the command would reject', () => {
    const good = buildResultsFile({ commitSha: SHA, runAt: RUN_AT, ciRunUrl: 'https://github.com/o/r/actions/runs/1' });
    expect(good.ciRunUrl).toBe('https://github.com/o/r/actions/runs/1');
    expect(buildResultsFile({ commitSha: SHA, runAt: RUN_AT, ciRunUrl: 'https://example.com/run/1' }).ciRunUrl).toBeUndefined();
  });

  it('writes no run_kind field: the command sets runKind itself', () => {
    expect(Object.keys(buildResultsFile({ commitSha: SHA, runAt: RUN_AT }))).toEqual(['commitSha', 'environment', 'runAt', 'results']);
  });

  it('is still a valid file with no rows, which records every registered control as error', () => {
    const file = buildResultsFile({ commitSha: SHA, runAt: RUN_AT });
    expect(file.results).toEqual([]);
    expect(checkResultsFile(file)).toEqual([]);
  });

  it('reports a commit SHA or runAt the command would reject', () => {
    expect(checkResultsFile({ commitSha: 'nope', environment: 'ci', runAt: '16 Oct 2026', results: [] })).toEqual([
      'commitSha must be 40 lower-case hex characters: nope',
      'runAt must be an ISO date-time with an offset: 16 Oct 2026',
    ]);
  });
});

describe('the registered-control filter (OPS.UNKNOWN_TEST_NAME)', () => {
  // The three names a single real unit file yields today, none of them a registered control.
  const CRON_TEST_IDS: readonly string[] = ['platform.cron.next', 'platform.cron.parses', 'platform.cron.slot'];

  it('drops a name no active control is registered under, because one would fail the whole batch', () => {
    const rows = [
      { testName: 'pay.c5.pay_independent_of_invoice', outcome: 'pass' as const },
      ...CRON_TEST_IDS.map((testName) => ({ testName, outcome: 'pass' as const })),
    ];
    const split = splitByRegistered(rows, ['pay.c5.pay_independent_of_invoice', 'standing.dr_chain_verifies']);
    expect(split.kept).toEqual([{ testName: 'pay.c5.pay_independent_of_invoice', outcome: 'pass' }]);
    expect(split.unregistered).toEqual([...CRON_TEST_IDS]);
  });

  it('keeps a failing control rather than dropping the row that would revoke a claim', () => {
    const split = splitByRegistered([{ testName: 'ops.c5.fraud_finding_two_person', outcome: 'fail' }], [
      'ops.c5.fraud_finding_two_person',
    ]);
    expect(split.kept).toEqual([{ testName: 'ops.c5.fraud_finding_two_person', outcome: 'fail' }]);
    expect(split.unregistered).toEqual([]);
  });

  it('normalises a legacy spelling in the registered list before comparing (33 §7.2)', () => {
    const split = splitByRegistered([{ testName: 'platform.outbox_atomic_with_state', outcome: 'pass' }], [
      'plt_outbox_atomic_with_state',
    ]);
    expect(split.kept).toHaveLength(1);
    expect(split.unregistered).toEqual([]);
  });

  it('invents no row for a registered control that did not run: the command fills those in as error', () => {
    const split = splitByRegistered([], ['pay.c5.statement_before_money']);
    expect(split.kept).toEqual([]);
    expect(split.unregistered).toEqual([]);
  });
});
