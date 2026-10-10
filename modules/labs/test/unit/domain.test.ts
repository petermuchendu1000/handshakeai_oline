import { describe, expect, test } from 'vitest';
import { billingPeriodOn, dueOn, hoursAmountMinor, invoiceTotals, isInvoiceTransitionAllowed, secondsToHourMilli } from '../../src/domain/billing';
import { noticeGivenDays, practitionerCountBand, suppressSmallN, SMALL_N } from '../../src/domain/notices';
import { diffClauses, nextVersionLabel, proposeChangeType } from '../../src/domain/standards';
import { completionBps } from '../../src/domain/scope';
import { minimumNoticeDays, paysLessThanPredecessor } from '../../src/domain/engagements';
import { isPhaseTransitionAllowed } from '../../src/domain/project';
import { defaultWorkflowGraph, validateWorkflow } from '../../src/domain/workflow';
import { demandWeeks, weekStart, weekWindow } from '../../src/domain/demand';

describe('labs billing', () => {
  test('hoursAmountMinor rounds half-up (00 §7.1)', () => {
    // 3600 s at 100/hr = 100; 1800 s at 100/hr = 50; 1799 s at 100/hr → (179900+1800)/3600 = 50 (49.97 → 50 half-up)
    expect(hoursAmountMinor(100n, 3600n)).toBe(100n);
    expect(hoursAmountMinor(100n, 1800n)).toBe(50n);
    expect(hoursAmountMinor(1n, 1801n)).toBe(1n); // (1801+1800)/3600 = 1 (half-up at 0.5003)
  });
  test('secondsToHourMilli is thousandths of an hour half-up', () => {
    expect(secondsToHourMilli(3600n)).toBe(1000n);
    expect(secondsToHourMilli(1800n)).toBe(500n);
  });
  test('invoiceTotals sums lines and adds tax', () => {
    expect(invoiceTotals([{ amountMinor: 100n }, { amountMinor: 250n }], 70n)).toEqual({ subtotalMinor: 350n, taxMinor: 70n, totalMinor: 420n });
  });
  test('invoice status machine: draft→issued→overdue→paid, never back to draft', () => {
    expect(isInvoiceTransitionAllowed('draft', 'issued')).toBe(true);
    expect(isInvoiceTransitionAllowed('issued', 'overdue')).toBe(true);
    expect(isInvoiceTransitionAllowed('overdue', 'paid')).toBe(true);
    expect(isInvoiceTransitionAllowed('issued', 'draft')).toBe(false);
    expect(isInvoiceTransitionAllowed('paid', 'issued')).toBe(false);
  });
  test('billing period is the first of the month; due date adds terms', () => {
    expect(billingPeriodOn('2026-10-17')).toBe('2026-10-01');
    expect(dueOn('2026-10-01', 30)).toBe('2026-10-31');
  });
});

describe('labs notices and small-n (X10, D-19)', () => {
  test('noticeGivenDays never negative', () => {
    expect(noticeGivenDays('2026-10-01', '2026-10-08')).toBe(7);
    expect(noticeGivenDays('2026-10-08', '2026-10-01')).toBe(0);
  });
  test('suppressSmallN hides counts below 5', () => {
    expect(suppressSmallN(4)).toBeNull();
    expect(suppressSmallN(SMALL_N)).toBe(5);
    expect(suppressSmallN(20)).toBe(20);
  });
  test('practitionerCountBand buckets', () => {
    expect(practitionerCountBand(3)).toBe('fewer_than_5');
    expect(practitionerCountBand(5)).toBe('5_to_19');
    expect(practitionerCountBand(20)).toBe('20_plus');
  });
});

describe('labs standards (C3 Rule Lock)', () => {
  test('proposeChangeType: first version initial; scoring change is a threshold change', () => {
    expect(proposeChangeType(false, [], false)).toBe('initial');
    expect(proposeChangeType(true, [], true)).toBe('threshold_change');
    expect(proposeChangeType(true, [{ clauseKey: 'a', change: 'added' }], false)).toBe('criterion_change');
    expect(proposeChangeType(true, [{ clauseKey: 'a', change: 'modified' }], false)).toBe('clarification');
  });
  test('nextVersionLabel: first is 1.0; clarification bumps minor, else major', () => {
    expect(nextVersionLabel(null, null)).toBe('1.0');
    expect(nextVersionLabel('1.0', 'clarification')).toBe('1.1');
    expect(nextVersionLabel('1.3', 'criterion_change')).toBe('2.0');
  });
  test('diffClauses marks added, removed, modified, unchanged by hash', () => {
    const before = [{ clauseKey: 'a', bodySha256: 'x' }, { clauseKey: 'b', bodySha256: 'y' }];
    const after = [{ clauseKey: 'a', bodySha256: 'x' }, { clauseKey: 'b', bodySha256: 'z' }, { clauseKey: 'c', bodySha256: 'w' }];
    const d = new Map(diffClauses(before, after).map((r) => [r.clauseKey, r.change]));
    expect(d.get('a')).toBe('unchanged');
    expect(d.get('b')).toBe('modified');
    expect(d.get('c')).toBe('added');
  });
});

describe('labs scope, engagements, phase, workflow', () => {
  test('completionBps is the fraction of complete steps in basis points', () => {
    expect(completionBps([true, true, true, true, true, true])).toBe(10000);
    expect(completionBps([true, false, false, false, false, false])).toBe(1667);
  });
  test('minimumNoticeDays uses the long value over the threshold (C2, D-39)', () => {
    const p = { long: 7, short: 3, longThresholdDays: 28 };
    expect(minimumNoticeDays(30, p)).toBe(7);
    expect(minimumNoticeDays(14, p)).toBe(3);
  });
  test('paysLessThanPredecessor compares the same unit and currency (C3 label)', () => {
    const pred = { rateMinor: 5000n, rateUnit: 'hour', currency: 'USD' };
    expect(paysLessThanPredecessor(4000n, 'hour', 'USD', pred)).toBe(true);
    expect(paysLessThanPredecessor(6000n, 'hour', 'USD', pred)).toBe(false);
    expect(paysLessThanPredecessor(4000n, 'item', 'USD', pred)).toBe(false); // different unit: not comparable
    expect(paysLessThanPredecessor(4000n, 'hour', 'USD', null)).toBe(false);
  });
  test('phase transitions: scoping→contracting allowed; pilot→production allowed; no skip', () => {
    expect(isPhaseTransitionAllowed('scoping', 'contracting')).toBe(true);
    expect(isPhaseTransitionAllowed('pilot', 'production')).toBe(true);
    expect(isPhaseTransitionAllowed('pilot', 'winding_down')).toBe(true);
    expect(isPhaseTransitionAllowed('scoping', 'production')).toBe(false);
    expect(isPhaseTransitionAllowed('complete', 'production')).toBe(false);
  });
  test('the house default workflow validates (C10)', () => {
    expect(validateWorkflow(defaultWorkflowGraph(2), 2)).toEqual([]);
  });
});

describe('labs demand schedule (13 §5.2; 14 §4.2 S(w) and P(w))', () => {
  const eng = (over: Partial<Parameters<typeof demandWeeks>[0][number]> = {}) => ({
    fieldId: '0199aaaa-0000-7000-8000-00000000000a', placesCount: 4, hoursPerWeekMin: 10,
    expectedStartOn: '2026-10-05', expectedEndOn: '2026-11-01', ...over,
  });

  test('weekStart is the ISO Monday, matching staffing.demand_forecasts.week_on', () => {
    expect(weekStart('2026-10-10')).toBe('2026-10-05'); // a Saturday → that week's Monday
    expect(weekStart('2026-10-05')).toBe('2026-10-05');
    expect(weekWindow('2026-10-10', 3)).toEqual(['2026-10-05', '2026-10-12', '2026-10-19']);
  });

  test('a signed SOW states signed seconds and nothing pipeline', () => {
    const rows = demandWeeks([eng()], weekWindow('2026-10-10', 2), true);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ weekOn: '2026-10-05', signedSowSeconds: 4 * 10 * 3600, pipelineSeconds: 0, pipelineWeightedSeconds: 0, engagementsCounted: 1 });
  });

  test('an unsigned SOW states unweighted pipeline seconds, never a weighted figure (D-38 open)', () => {
    const rows = demandWeeks([eng()], weekWindow('2026-10-10', 1), false);
    expect(rows[0]).toMatchObject({ signedSowSeconds: 0, pipelineSeconds: 4 * 10 * 3600, pipelineWeightedSeconds: 0 });
  });

  test('withheld places are unknown, not zero: they add no seconds and are counted apart', () => {
    const rows = demandWeeks([eng({ placesCount: null }), eng()], weekWindow('2026-10-10', 1), true);
    expect(rows[0]).toMatchObject({ signedSowSeconds: 4 * 10 * 3600, engagementsCounted: 1, engagementsWithUnknownPlaces: 1 });
  });

  test('an engagement contributes only to the weeks it runs', () => {
    const rows = demandWeeks([eng({ expectedStartOn: '2026-10-05', expectedEndOn: '2026-10-09' })], weekWindow('2026-10-10', 3), true);
    expect(rows.map((r) => r.weekOn)).toEqual(['2026-10-05']);
  });

  test('two fields in one week stay separate rows', () => {
    const rows = demandWeeks([eng(), eng({ fieldId: '0199aaaa-0000-7000-8000-00000000000b', placesCount: 1 })], weekWindow('2026-10-10', 1), true);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.signedSowSeconds)).toEqual([4 * 10 * 3600, 1 * 10 * 3600]);
  });
});
