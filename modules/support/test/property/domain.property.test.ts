import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { addCalendarMonths, extendedDueAt, statutoryDueAt } from '../../src/domain/privacy';
import { containsPii, scrubPii } from '../../src/domain/scrub';

describe('statutory privacy clocks', () => {
  test('(UK) GDPR response is never later than the day count from receipt', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date('2024-01-01'), max: new Date('2030-12-31'), noInvalidDate: true }), fc.constantFrom('gdpr', 'uk_gdpr') as fc.Arbitrary<'gdpr' | 'uk_gdpr'>, (d, regime) => {
        const received = d.toISOString();
        const due = statutoryDueAt(regime, received, 30);
        expect(Date.parse(due)).toBeLessThanOrEqual(Date.parse(received) + 31 * 86_400_000);
        expect(Date.parse(due)).toBeGreaterThan(Date.parse(received));
      }),
    );
  });

  test('the extended due is always on or after the first due', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date('2024-01-01'), max: new Date('2030-12-31'), noInvalidDate: true }), fc.constantFrom('gdpr', 'uk_gdpr', 'ccpa_cpra', 'other') as fc.Arbitrary<'gdpr' | 'uk_gdpr' | 'ccpa_cpra' | 'other'>, (d, regime) => {
        const received = d.toISOString();
        const first = statutoryDueAt(regime, received, 30);
        const ext = extendedDueAt(regime, received, first, 60);
        expect(Date.parse(ext)).toBeGreaterThanOrEqual(Date.parse(first));
      }),
    );
  });

  test('addCalendarMonths never lands on an impossible date', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date('2024-01-01'), max: new Date('2030-12-31'), noInvalidDate: true }), fc.integer({ min: 1, max: 12 }), (d, months) => {
        const out = new Date(addCalendarMonths(d.toISOString(), months));
        expect(Number.isNaN(out.getTime())).toBe(false);
      }),
    );
  });
});

describe('PII scrubber is idempotent and removes what it flags', () => {
  test('scrubbing twice equals scrubbing once, and a scrubbed string has no PII the scrubber recognises', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        const once = scrubPii(s);
        expect(scrubPii(once)).toBe(once);
        expect(containsPii(once)).toBe(false);
      }),
    );
  });

  test('a conventional email is always removed', () => {
    fc.assert(
      fc.property(
        fc.emailAddress().filter((e) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(e)),
        (email) => {
          expect(scrubPii(`contact ${email} now`)).not.toContain(email);
        },
      ),
    );
  });
});
