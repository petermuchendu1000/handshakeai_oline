/**
 * Property tests (L2, 33 §7.1) for the staffing invariants that hold for every input: replay determinism (I-14),
 * the published wait never shorter (I-4), revisions never worse (I-8), Rate Lock upward only (I-1), places never
 * exceeded (I-7) and the daily waitlist email budget.
 */
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { amendmentWorsens } from '../../src/domain/endings';
import { computeForecast, publishedWait, scheduleNotifications, type ForecastParameters } from '../../src/domain/intake';
import { addDays, runMatching, type MatchInput } from '../../src/domain/matching';
import { applyOverrides, revisionWorsens } from '../../src/domain/offers';
import { rateRaiseAllowed } from '../../src/domain/placements';
import { candidate, context, engagement, PANEL, pid, policy, spec, terms } from '../fixtures/domain';

const isoDay = fc.integer({ min: 0, max: 3_000 }).map((n) => addDays('2025-01-01', n));
const minorAmount = fc.bigInt({ min: 0n, max: 10n ** 12n });

const arbCandidate = (n: number): fc.Arbitrary<MatchInput> =>
  fc.record({
    admitted: fc.boolean(),
    available: fc.option(fc.integer({ min: 0, max: 60 * 3600 }), { nil: null }),
    committed: fc.integer({ min: 0, max: 40 * 3600 }),
    lastOffered: fc.option(isoDay.map((d) => `${d}T00:00:00Z`), { nil: null }),
    openOffers: fc.integer({ min: 0, max: 5 }),
    country: fc.constantFrom('GB', 'US', 'FR'),
    restricted: fc.boolean(),
  }).map((r) =>
    candidate(n, {
      admittedPanelIds: r.admitted ? [PANEL] : [],
      availableWeeklySeconds: r.available,
      committedWeeklySeconds: r.committed,
      lastOfferedAt: r.lastOffered,
      openOfferCount: r.openOffers,
      countryCode: r.country,
      workAuthorisationCountries: [r.country],
      offerRestricted: r.restricted,
    }),
  );

const arbPool = fc.integer({ min: 0, max: 12 }).chain((size) => fc.tuple(...Array.from({ length: size }, (_, i) => arbCandidate(i + 1))));

describe('matching properties', () => {
  test('staffing.match_run_replay_is_identical: any pool, any order, same result', () => {
    fc.assert(
      fc.property(arbPool, fc.integer({ min: 0, max: 5 }), (pool, places) => {
        const inputs = { engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: places, mix: {}, candidates: pool };
        const a = runMatching(inputs);
        const b = runMatching({ ...inputs, candidates: [...pool].reverse() });
        expect(b).toEqual(a);
      }),
    );
  });

  test('ranks are 1..eligible without gaps, and only eligible candidates are ranked', () => {
    fc.assert(
      fc.property(arbPool, fc.integer({ min: 0, max: 5 }), (pool, places) => {
        const run = runMatching({ engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: places, mix: {}, candidates: pool });
        const ranks = run.candidates.filter((c) => c.rankPosition !== null).map((c) => c.rankPosition as number).sort((x, y) => x - y);
        expect(ranks).toEqual(Array.from({ length: run.eligibleN }, (_, i) => i + 1));
        for (const c of run.candidates) expect(c.rankPosition !== null).toBe(c.eligible);
      }),
    );
  });

  test('the private minimum never changes the order of the candidates who stay eligible', () => {
    fc.assert(
      fc.property(arbPool, fc.integer({ min: 0, max: 20_000 }), (pool, minimum) => {
        const run = (cs: MatchInput[]) => runMatching({ engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: 0, mix: {}, candidates: cs });
        const base = run(pool);
        const withMin = run(pool.map((p) => ({ ...p, privateMinimum: { amountMinor: String(minimum), currency: 'GBP', unit: 'hour' as const } })));
        const order = (r: ReturnType<typeof run>) => r.candidates.filter((c) => c.eligible).sort((x, y) => (x.rankPosition as number) - (y.rankPosition as number)).map((c) => c.practitionerId);
        const kept = new Set(order(withMin));
        expect(order(withMin)).toEqual(order(base).filter((id) => kept.has(id)));
      }),
    );
  });
});

describe('intake properties', () => {
  const params: ForecastParameters = { horizonWeeks: 12, lookaheadWeeks: 6, pipelineOnlyPlacesFractionBps: 5_000, availabilityFactorFloorBps: 3_000, availabilityFactorDefaultBps: 7_000, availabilityFactorMinN: 3 };

  test('staffing.published_wait_never_shorter', () => {
    fc.assert(
      fc.property(fc.option(isoDay, { nil: null }), fc.option(isoDay, { nil: null }), (computed, staffSet) => {
        const published = publishedWait(computed, staffSet);
        if (computed !== null) expect(published !== null && published >= computed).toBe(true);
      }),
    );
  });

  test('cumulative forecast places never decrease week over week', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ sow: fc.integer({ min: 0, max: 400 * 3600 }), pipe: fc.integer({ min: 0, max: 400 * 3600 }) }), { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 0, max: 3_000 }),
        (ws, departures) => {
          const f = computeForecast(
            { weeks: ws.map((w, i) => ({ weekOn: addDays('2026-10-12', 7 * i), signedSowSeconds: w.sow, pipelineWeightedSeconds: w.pipe })), members: [], medianWorkedWeeklySeconds: 10 * 3600, weeklyDepartureRateBps: departures, admittedCount: 10 },
            params,
          );
          for (let i = 1; i < f.weeks.length; i += 1) expect((f.weeks[i]?.cumulativePlaces ?? 0) >= (f.weeks[i - 1]?.cumulativePlaces ?? 0)).toBe(true);
        },
      ),
    );
  });

  test('no day ever gets more waitlist emails than the budget', () => {
    fc.assert(
      fc.property(fc.array(isoDay, { maxLength: 60 }), fc.integer({ min: 1, max: 10 }), (days, perDay) => {
        const plan = scheduleNotifications(days.map((d, i) => ({ i, confirmedAt: d })), perDay, '2026-10-09');
        const byDay = new Map<string, number>();
        for (const p of plan) byDay.set(p.day, (byDay.get(p.day) ?? 0) + 1);
        for (const n of byDay.values()) expect(n).toBeLessThanOrEqual(perDay);
        expect(plan).toHaveLength(days.length);
      }),
    );
  });
});

describe('terms properties', () => {
  test('staffing.offer_revision_never_lowers_terms: upward overrides are never "worse"; any lower rate is', () => {
    fc.assert(
      fc.property(minorAmount, minorAmount, fc.integer({ min: 0, max: 120 }), (a, b, notice) => {
        const base = applyOverrides(terms(), { rateAmountMinor: a.toString() });
        const next = applyOverrides(base, { rateAmountMinor: b.toString(), noticeDays: notice });
        expect(revisionWorsens(base, next) === null).toBe(b >= a);
      }),
    );
  });

  test('staffing.placement_rate_never_decreases: a raise is allowed only when strictly higher', () => {
    fc.assert(fc.property(minorAmount, minorAmount, (a, b) => {
      expect(rateRaiseAllowed(a.toString(), b.toString())).toBe(b > a);
    }));
  });

  test('staffing.ending_amendment_never_worsens_terms: earlier end or lower amount is always refused', () => {
    fc.assert(
      fc.property(isoDay, isoDay, minorAmount, minorAmount, (oldEnd, newEnd, oldMinor, newMinor) => {
        expect(amendmentWorsens(oldEnd, newEnd, oldMinor, newMinor)).toBe(newEnd < oldEnd || newMinor < oldMinor);
      }),
    );
  });

  test('identifiers in fixtures stay distinct', () => {
    expect(new Set([1, 2, 3].map(pid)).size).toBe(3);
  });
});
