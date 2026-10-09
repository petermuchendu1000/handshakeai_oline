import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { AlphaEngine } from '../../src/domain/stats/alpha-engine';
import { krippendorffAlpha, type Unit } from '../../src/domain/stats/krippendorff';
import { wilson } from '../../src/domain/stats/proportion';
import { Xoshiro128StarStar } from '../../src/domain/stats/prng';
import { decideSampling, drawBelow } from '../../src/domain/sampling';
import { revisedOutcome, roundOutcome } from '../../src/domain/calibration';
import { challengeEffect } from '../../src/domain/challenge';
import { evidenceGaps } from '../../src/domain/authenticity';

const unitsArb = fc.array(fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 1, maxLength: 5 }), { minLength: 2, maxLength: 25 });
const toUnits = (raw: number[][]): Unit[] => raw.map((values, i) => ({ itemId: String(i), values }));

describe('stats properties', () => {
  test('quality.stats.alpha_engine_matches_reference: the bootstrap engine equals the direct α', () => {
    fc.assert(fc.property(unitsArb, fc.constantFrom('nominal', 'ordinal', 'interval' as const), (raw, scale) => {
      const units = toUnits(raw);
      const direct = krippendorffAlpha(units, scale).value;
      const engine = new AlphaEngine(units.map((x) => [x]), scale).full().value;
      if (direct === null) expect(engine).toBeNull();
      else expect(engine).toBeCloseTo(direct, 9);
    }));
  });
  test('α ≤ 1 and invariant to the order of values within a unit', () => {
    fc.assert(fc.property(unitsArb, (raw) => {
      const a = krippendorffAlpha(toUnits(raw), 'nominal').value;
      const b = krippendorffAlpha(toUnits(raw.map((v) => [...v].reverse())), 'nominal').value;
      if (a !== null) {
        expect(a).toBeLessThanOrEqual(1 + 1e-12);
        expect(b).toBeCloseTo(a, 12);
      }
    }));
  });
  test('Wilson interval contains the point estimate and stays in [0, 1]', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 500 }), fc.double({ min: 0, max: 1, noNaN: true }), (n, p) => {
      const x = Math.round(p * n);
      const w = wilson(x, n);
      expect(w).not.toBeNull();
      expect((w?.low ?? 0) - 1e-12).toBeLessThanOrEqual(x / n);
      expect((w?.high ?? 1) + 1e-12).toBeGreaterThanOrEqual(x / n);
      expect(w?.low).toBeGreaterThanOrEqual(0);
      expect(w?.high).toBeLessThanOrEqual(1);
    }));
  });
  test('Lemire bounded ints stay in range', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 0xffffffff }), { minLength: 4, maxLength: 4 }), fc.integer({ min: 1, max: 1_000_000 }), (s, n) => {
      const r = new Xoshiro128StarStar(s as [number, number, number, number]);
      for (let i = 0; i < 20; i += 1) {
        const v = r.boundedInt(n);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(n);
      }
    }));
  });
});

describe('rule properties', () => {
  const hex16 = fc.stringMatching(/^[0-9a-f]{16}$/);
  test('quality.sampling.immutable_and_reproducible: the same draw always gives the same decision', () => {
    fc.assert(fc.property(hex16, fc.integer({ min: 1000, max: 10000 }), (draw, bps) => {
      const facts = { purpose: 'production' as const, revisionNo: 1, isReworkResubmission: false, authenticitySignalOnBriefOrOpenInvestigation: false, authorPriorSubmissionsOnEngagement: 99, authorSubmissionsSinceRelease: null };
      const rates = { sampleRateBps: bps, rampUpFullReviewCount: 10, postReleaseFullReviewCount: 3 };
      const a = decideSampling(facts, rates, draw);
      expect(decideSampling(facts, rates, draw)).toEqual(a);
      expect(a.isSampled).toBe(drawBelow(draw, bps));
      expect(Number(BigInt(`0x${draw}`)) / 2 ** 64 < bps / 10000 || !a.isSampled || bps === 10000).toBe(true);
    }));
  });
  test('missing key never reduces review: π = 1', () => {
    const d = decideSampling({ purpose: 'production', revisionNo: 1, isReworkResubmission: false, authenticitySignalOnBriefOrOpenInvestigation: false, authorPriorSubmissionsOnEngagement: 50, authorSubmissionsSinceRelease: null }, { sampleRateBps: 2000, rampUpFullReviewCount: 10, postReleaseFullReviewCount: 3 }, null);
    expect(d.isSampled).toBe(true);
    expect(d.inclusionProbabilityBps).toBe(10000);
  });
  test('quality.gold.retroactive_never_penalises: a revised outcome is never below the first', () => {
    fc.assert(fc.property(fc.integer({ min: 3, max: 50 }), fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 50 }), (m, kRaw, sRaw, xRaw) => {
      const k = 1 + (kRaw % m);
      const s = sRaw % (m + 1);
      const x = s === 0 ? 0 : xRaw % (s + 1);
      const first = roundOutcome({ itemCount: m, thresholdCount: k, scored: m, matched: Math.min(m, x + 1) });
      const recomputed = roundOutcome({ itemCount: m, thresholdCount: k, scored: s, matched: x });
      const out = revisedOutcome(first, recomputed);
      if (first === 'calibrated') expect(out).toBe('calibrated');
    }));
  });
  test('quality.c5.challenge_never_moves_away_from_acceptance', () => {
    const decisions = ['approved', 'rework_requested', 'not_accepted'] as const;
    fc.assert(fc.property(fc.constantFrom(...decisions), fc.constantFrom(null, ...decisions), fc.constantFrom('upheld', 'revised', 'overturned' as const), fc.constantFrom('accepted', 'rework_requested', 'not_accepted'), (orig, next, outcome, status) => {
      const r = challengeEffect({ subject: 'review', assessmentStatus: status, originalDecision: orig, outcome, points: [], newDecision: next, newBand: null });
      const rank = { not_accepted: 0, rework_requested: 1, approved: 2 } as const;
      if ('effect' in r && r.newDecision !== null) expect(rank[r.newDecision]).toBeGreaterThanOrEqual(rank[orig]);
      if ('effect' in r && status === 'accepted') expect(r.effect).toBe('none');
    }));
  });
  test('quality.c16.restriction_proposal_requires_evidence_standard (domain): detector-only never meets AE-1', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom('stylistic_shift', 'model_output_similarity' as const), { minLength: 1, maxLength: 4 }), (types) => {
      const gaps = evidenceGaps({ signals: types.map((t, i) => ({ signalType: t, source: `r${i}`, status: 'linked' })), hasWrittenAnalysis: true, expertCoSignRequired: false, expertCoSigned: false, accountRequestedAt: 'x', accountReceivedAt: 'y', accountWindowEnded: true, waivedWithLegalApproval: false, evidenceItemCount: 2, aiUsePolicyRef: 'p' });
      expect(gaps).toContain('detector_only');
    }));
  });
});
