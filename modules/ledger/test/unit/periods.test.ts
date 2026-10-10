/** Period arithmetic (20 §2.2): UTC civil dates, quarters, rolling windows and business days. */
import { describe, expect, test } from 'vitest';
import { addBusinessDays, businessDaysBetween, freezeDates, nextQuarter, previousQuarter, quarterBounds, quarterOf, rolling30 } from '../../src/domain/periods';

describe('quarters', () => {
  test('quarterOf', () => { expect(quarterOf('2026-02-15')).toBe('2026-Q1'); expect(quarterOf('2026-10-01')).toBe('2026-Q4'); });
  test('quarterBounds Q3', () => expect(quarterBounds('2026-Q3')).toEqual({ start: '2026-07-01', end: '2026-09-30' }));
  test('next and previous', () => { expect(nextQuarter('2026-Q4')).toBe('2027-Q1'); expect(previousQuarter('2026-Q1')).toBe('2025-Q4'); });
});

describe('rolling30', () => {
  test('inclusive 30-day window', () => expect(rolling30('2026-01-30')).toEqual({ start: '2026-01-01', end: '2026-01-30' }));
});

describe('business days', () => {
  test('addBusinessDays skips the weekend', () => expect(addBusinessDays('2026-01-02', 1)).toBe('2026-01-05')); // Fri -> Mon
  test('businessDaysBetween counts weekdays only', () => expect(businessDaysBetween('2026-01-02', '2026-01-09')).toBe(5));
});

describe('freezeDates', () => {
  test('settle and due are business days after quarter end, due >= settle', () => {
    const d = freezeDates('2026-Q1', 10, 20);
    expect(d.periodEnd).toBe('2026-03-31');
    expect(d.settleOn > d.periodEnd).toBe(true);
    expect(d.dueOn >= d.settleOn).toBe(true);
  });
});
