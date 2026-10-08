import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { addSeconds, civilDate, civilDateIn, compareInstants, instant, instantFromEpochMs, isInstant, parseInstant, secondsBetween } from '../src/index';

describe('time (00 §7.2)', () => {
  test('instants need an explicit offset and normalise to UTC milliseconds', () => {
    expect(parseInstant('2026-10-16T09:12:03Z')).toBe('2026-10-16T09:12:03.000Z');
    expect(parseInstant('2026-10-16T10:12:03.120+01:00')).toBe('2026-10-16T09:12:03.120Z');
    expect(parseInstant('2026-10-16T09:12:03')).toBeNull();
    expect(isInstant('2026-10-16T09:12:03.120Z')).toBe(true);
    expect(() => instant('yesterday')).toThrow();
  });

  test('civil dates are real calendar days in a named zone', () => {
    expect(civilDate('2028-02-29')).toBe('2028-02-29');
    expect(() => civilDate('2026-02-29')).toThrow();
    const at = instant('2026-10-16T23:30:00.000Z');
    expect(civilDateIn(at, 'UTC')).toBe('2026-10-16');
    expect(civilDateIn(at, 'Europe/London')).toBe('2026-10-17');
    expect(civilDateIn(at, 'America/Los_Angeles')).toBe('2026-10-16');
  });

  test('durations are integer seconds', () => {
    expect(() => addSeconds(instant('2026-10-16T00:00:00Z'), 1.5)).toThrow();
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4_000_000_000_000 }), fc.integer({ min: -10_000_000, max: 10_000_000 }), (ms, s) => {
        const a = instantFromEpochMs(ms - (ms % 1000));
        const b = addSeconds(a, s);
        expect(secondsBetween(a, b)).toBe(s);
        expect(compareInstants(b, a)).toBe(Math.sign(s));
      }),
    );
  });
});
