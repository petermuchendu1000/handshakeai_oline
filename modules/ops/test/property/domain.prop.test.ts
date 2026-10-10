import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { computeAllowance } from '../../src/domain/exposure';
import { checkRuleInputs, SEEDED_FORBIDDEN_INPUTS, type CatalogueInput } from '../../src/domain/c9';
import { drawSample } from '../../src/domain/sampling';
import { personalCapAllowed } from '../../src/domain/exposure';

const RUNS = Number(process.env['FC_NUM_RUNS'] ?? 100);

describe('ops domain properties', () => {
  test('ops.c14.cap_never_exceeded: allowed ⇒ logged + estimate ≤ every effective cap', () => {
    fc.assert(
      fc.property(
        fc.record({
          defaultDaily: fc.integer({ min: 1, max: 100000 }),
          defaultWeekly: fc.integer({ min: 1, max: 700000 }),
          override: fc.integer({ min: 1, max: 100000 }),
          personal: fc.integer({ min: 1, max: 100000 }),
          loggedToday: fc.integer({ min: 0, max: 100000 }),
          loggedWeek: fc.integer({ min: 0, max: 700000 }),
          est: fc.integer({ min: 0, max: 100000 }),
        }),
        (i) => {
          const a = computeAllowance({ optedIn: true, consentedCategories: ['g'], categoryKeys: ['g'], defaultDailyCap: i.defaultDaily, defaultWeeklyCap: i.defaultWeekly, overrideDailyCaps: [i.override], overrideWeeklyCaps: [], personalDailyCap: i.personal, personalWeeklyCap: null, loggedToday: i.loggedToday, loggedThisWeek: i.loggedWeek, inFlightEstimateMax: i.est });
          if (a.allowed) {
            expect(i.loggedToday + i.est).toBeLessThanOrEqual(a.effectiveDailyCap);
            expect(i.loggedWeek + i.est).toBeLessThanOrEqual(a.effectiveWeeklyCap);
          }
          // The effective cap never exceeds any input cap (only-lower, OTS-9).
          expect(a.effectiveDailyCap).toBeLessThanOrEqual(Math.min(i.defaultDaily, i.override, i.personal));
        },
      ),
      { numRuns: RUNS },
    );
  });

  test('ops.c9.rule_inputs_allowed_only: any declared forbidden input always refuses activation', () => {
    const catalogue: CatalogueInput[] = [
      { inputKey: 'work_log.session_intervals', c9Class: 'allowed', disclosedOnM11Version: null, isActive: true },
      ...SEEDED_FORBIDDEN_INPUTS.map((k) => ({ inputKey: k, c9Class: 'forbidden' as const, disclosedOnM11Version: null, isActive: true })),
    ];
    fc.assert(
      fc.property(fc.subarray([...SEEDED_FORBIDDEN_INPUTS], { minLength: 1 }), fc.boolean(), (forbidden, withAllowed) => {
        const inputs = withAllowed ? ['work_log.session_intervals', ...forbidden] : forbidden;
        const r = checkRuleInputs(inputs, catalogue);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toBe('forbidden');
      }),
      { numRuns: RUNS },
    );
  });

  test('personalCapAllowed is true only when the personal cap is positive and ≤ the default', () => {
    fc.assert(
      fc.property(fc.integer({ min: -100, max: 100000 }), fc.integer({ min: 1, max: 100000 }), (p, d) => {
        expect(personalCapAllowed(p, d)).toBe(p > 0 && p <= d);
      }),
      { numRuns: RUNS },
    );
  });

  test('drawSample returns at most `size` distinct members of the population, deterministically', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 0, maxLength: 20 }), fc.integer({ min: 0, max: 10 }), fc.integer({ min: 0, max: 2 ** 31 - 1 }), (pop, size, seed) => {
        const s1 = drawSample(pop, size, seed);
        const s2 = drawSample([...pop].reverse(), size, seed);
        expect(s1).toEqual(s2);
        expect(s1.length).toBeLessThanOrEqual(Math.min(size, pop.length));
        expect(new Set(s1).size).toBe(s1.length);
        for (const x of s1) expect(pop).toContain(x);
      }),
      { numRuns: RUNS },
    );
  });
});
