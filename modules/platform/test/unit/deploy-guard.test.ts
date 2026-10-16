/**
 * The deploy guard's rules (26 §4.4 item 10, §7; 33 §5.4, §11.2; ADR-0032 item 3), as `domain/deploy-guard.ts`
 * decides them. Every fact is passed in, so these are the whole table of windows without a database.
 *
 * The case this file exists for: the guard must FAIL CLOSED. `deploy-production.yml` counts
 * `[.windows[] | select(.blocking == true)] | length` and deploys when it is 0, so a fact the guard could not
 * read has to come back as a blocking window. A guard that answered "clear" because 17's query is not registered
 * would wave a release into a pay run (C5).
 */
import { describe, expect, test } from 'vitest';
import type { Instant } from '@pantheons/kernel';
import { deployGuardWindows, UNREADABLE, type DeployGuardFacts, type PayRunFact } from '../../src/domain/deploy-guard';

const NOW = '2026-10-16T09:00:00.000Z' as Instant;

/** Nothing is happening: no run, no freeze, no window, no incident. Every test changes one fact. */
const clear: DeployGuardFacts = {
  now: NOW,
  namedIncident: null,
  payRuns: [],
  payCycles: [],
  prepareDeadlineHours: 24,
  freezeBeforePayHours: 12,
  freeze: null,
  publications: [],
  activeMaintenance: [],
  announcedMaintenance: [],
  openIncidents: [],
};

const facts = (change: Partial<DeployGuardFacts>): DeployGuardFacts => ({ ...clear, ...change });
const blocking = (change: Partial<DeployGuardFacts>) => deployGuardWindows(facts(change)).filter((w) => w.blocking);

const run = (over: Partial<PayRunFact> = {}): PayRunFact => ({
  payRunId: '11111111-1111-7111-8111-111111111111',
  status: 'draft',
  scheduledPayOn: '2026-10-30',
  sendNotBeforeAt: '2026-10-30T06:00:00.000Z' as Instant,
  ...over,
});

describe('deploy guard: nothing to report', () => {
  test('an empty system blocks nothing and hides nothing', () => {
    expect(deployGuardWindows(clear)).toEqual([]);
  });
});

describe('deploy guard: pay runs (33 §5.4, §11.2 row 1, C5)', () => {
  test.each([['approved'], ['sending']] as const)('a run that is %s is in flight and blocks', (status) => {
    const [window] = blocking({ payRuns: [run({ status, sendNotBeforeAt: null })] });
    expect(window).toMatchObject({ kind: 'pay_run', reason: 'pay_run_in_flight', blocking: true, unavailable: false });
  });

  test.each([['draft'], ['ready'], ['late']] as const)('a %s run outside its preparation window does not block', (status) => {
    // send_not_before_at is 2026-10-30T06:00Z and the deadline is 24 h, so the window opens on the 29th.
    expect(blocking({ payRuns: [run({ status })] })).toEqual([]);
  });

  test.each([['draft'], ['ready']] as const)('a %s run inside pay.prepare_deadline_hours blocks', (status) => {
    const found = blocking({ now: '2026-10-29T07:00:00.000Z' as Instant, payRuns: [run({ status })] });
    expect(found.map((w) => w.reason)).toContain('pay_run_within_prepare_deadline');
  });

  test('a late run is inside the window however long ago its send time was (33 §11.2 "until the run is sent")', () => {
    const found = blocking({ now: '2026-11-04T07:00:00.000Z' as Instant, payRuns: [run({ status: 'late' })] });
    expect(found.map((w) => w.reason)).toContain('pay_run_within_prepare_deadline');
  });

  test('a pay date inside platform.deploy_freeze_before_pay_hours blocks even with no run row yet', () => {
    const found = blocking({
      now: '2026-10-29T20:00:00.000Z' as Instant,
      payCycles: [{ scheduledPayOn: '2026-10-30', sendNotBeforeAt: '2026-10-30T06:00:00.000Z' as Instant }],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ reason: 'pay_day_within_freeze', endsOn: '2026-10-30' });
  });

  test('a sent run is paid: its pay date is no longer a freeze window', () => {
    expect(blocking({ now: '2026-10-30T09:00:00.000Z' as Instant, payRuns: [run({ status: 'sent', sendNotBeforeAt: null })] })).toEqual([]);
  });

  test('two pay dates on the same day are one window, not two', () => {
    const found = blocking({
      now: '2026-10-29T20:00:00.000Z' as Instant,
      payRuns: [run({ status: 'ready' })],
      payCycles: [{ scheduledPayOn: '2026-10-30', sendNotBeforeAt: '2026-10-30T06:00:00.000Z' as Instant }],
    });
    expect(found.filter((w) => w.reason === 'pay_day_within_freeze')).toHaveLength(1);
  });
});

describe('deploy guard: Ledger freeze and publication (33 §11.2 row 2, ADR-0032 item 3, C6)', () => {
  test.each([['computing'], ['in_review']])('a freeze that is %s blocks, with the quarter and its due date', (status) => {
    const [window] = blocking({ freeze: { quarter: '2026-Q3', status, dueOn: '2026-11-15' } });
    expect(window).toMatchObject({ kind: 'ledger_freeze', ref: '2026-Q3', reason: 'ledger_freeze_in_progress', endsOn: '2026-11-15' });
  });

  test.each([['open'], ['frozen']])('a freeze that is %s is not in progress and does not block', (status) => {
    expect(blocking({ freeze: { quarter: '2026-Q3', status, dueOn: '2026-11-15' } })).toEqual([]);
  });

  test('publication day blocks; a publication from another day does not', () => {
    const today = blocking({ publications: [{ quarter: '2026-Q3', status: 'published', publishedAt: '2026-10-16T05:00:00.000Z' }] });
    expect(today.map((w) => w.reason)).toEqual(['ledger_publication_day']);
    const yesterday = blocking({ publications: [{ quarter: '2026-Q3', status: 'published', publishedAt: '2026-10-15T05:00:00.000Z' }] });
    expect(yesterday).toEqual([]);
  });
});

describe('deploy guard: maintenance and incidents (33 §11.2 rows 3 and 4, S-08)', () => {
  const window = { windowId: '22222222-2222-7222-8222-222222222222', title: 'Database upgrade', startsAt: NOW, expectedEndAt: '2026-10-16T11:00:00.000Z' as Instant };

  test('a window in progress blocks and carries its end time (33 §5.4 "the window and its end time")', () => {
    const [found] = blocking({ activeMaintenance: [{ ...window, status: 'in_progress' }] });
    expect(found).toMatchObject({ kind: 'maintenance', reason: 'maintenance_in_progress', endsAt: '2026-10-16T11:00:00.000Z' });
  });

  test('an announced window is reported but does not block: the deploy log shows what is coming', () => {
    const all = deployGuardWindows(facts({ announcedMaintenance: [{ ...window, status: 'scheduled' }] }));
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ blocking: false, reason: 'maintenance_announced' });
  });

  test('an open critical incident blocks; a major one does not', () => {
    const critical = { ref: 'INC-ABC123', title: 'Sign-in failing', status: 'identified', impact: 'critical' };
    expect(blocking({ openIncidents: [critical] }).map((w) => w.ref)).toEqual(['INC-ABC123']);
    expect(blocking({ openIncidents: [{ ...critical, impact: 'major' }] })).toEqual([]);
  });

  test('the deploy that names the incident is let through, and only that incident', () => {
    const one = { ref: 'INC-ABC123', title: 'Sign-in failing', status: 'identified', impact: 'critical' };
    const two = { ref: 'INC-DEF456', title: 'Work log failing', status: 'monitoring', impact: 'critical' };
    const all = deployGuardWindows(facts({ namedIncident: 'INC-ABC123', openIncidents: [one, two] }));
    expect(all.find((w) => w.ref === 'INC-ABC123')).toMatchObject({ blocking: false, reason: 'critical_incident_named_by_deploy' });
    expect(all.find((w) => w.ref === 'INC-DEF456')).toMatchObject({ blocking: true, reason: 'critical_incident_open' });
  });

  test('naming an incident that is not an open critical one excuses nothing and says so', () => {
    const all = deployGuardWindows(facts({ namedIncident: 'INC-ZZZ999' }));
    expect(all).toEqual([expect.objectContaining({ blocking: false, reason: 'named_incident_not_open', ref: 'INC-ZZZ999' })]);
  });
});

describe('platform.deploy_guard_fails_closed_on_unreadable_facts (33 §5.4)', () => {
  test.each([
    ['17 pay runs', { payRuns: UNREADABLE, payCycles: UNREADABLE } as Partial<DeployGuardFacts>, 'pay_run'],
    ['pay.prepare_deadline_hours', { payRuns: [run({ status: 'ready' })], prepareDeadlineHours: UNREADABLE } as Partial<DeployGuardFacts>, 'pay_run'],
    ['platform.deploy_freeze_before_pay_hours', { payRuns: [run({ status: 'ready' })], freezeBeforePayHours: UNREADABLE } as Partial<DeployGuardFacts>, 'pay_run'],
    ['a run send_not_before_at', { payRuns: [run({ status: 'ready', sendNotBeforeAt: null })] } as Partial<DeployGuardFacts>, 'pay_run'],
    ['20 quarter freezes', { freeze: UNREADABLE } as Partial<DeployGuardFacts>, 'ledger_freeze'],
    ['20 publications', { publications: UNREADABLE } as Partial<DeployGuardFacts>, 'ledger_publication'],
  ])('a fact it cannot read (%s) is a blocking window, never silence', (_name, change, kind) => {
    const found = blocking(change);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((w) => w.unavailable && w.kind === kind && w.reason === 'fact_unreadable')).toBe(true);
  });

  test('an unreadable pay calendar never leaves the pay windows empty', () => {
    // The whole point: `[.windows[] | select(.blocking)] | length` must not be 0 when 17 cannot be read.
    expect(blocking({ payRuns: UNREADABLE, payCycles: UNREADABLE })).toHaveLength(1);
  });
});
