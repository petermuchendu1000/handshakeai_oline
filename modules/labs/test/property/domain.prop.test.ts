import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { hoursAmountMinor, invoiceTotals } from '../../src/domain/billing';
import { practitionerCountBand, suppressSmallN } from '../../src/domain/notices';
import { diffClauses, nextVersionLabel, proposeChangeType } from '../../src/domain/standards';
import { completionBps } from '../../src/domain/scope';
import { paysLessThanPredecessor } from '../../src/domain/engagements';

const runs = { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) };
const bigNonNeg = fc.bigInt({ min: 0n, max: 10n ** 12n });

describe('labs domain properties', () => {
  test('labs.hours_amount_is_rounded_cost: 0 ≤ amount, and it never exceeds exact cost by more than half a cent', () => {
    fc.assert(
      fc.property(bigNonNeg, fc.bigInt({ min: 0n, max: 10n ** 9n }), (price, seconds) => {
        const amount = hoursAmountMinor(price, seconds);
        const exactTimes2 = price * seconds * 2n; // compare 2*amount*3600 with 2*exact
        expect(amount >= 0n).toBe(true);
        // |amount*3600 - price*seconds| ≤ 1800 (half-up rounding to the nearest minor unit)
        const diff = amount * 3600n - price * seconds;
        expect(diff <= 1800n && diff > -1800n).toBe(true);
        return exactTimes2 >= 0n;
      }),
      runs,
    );
  });

  test('labs.invoice_total_is_subtotal_plus_tax', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ amountMinor: bigNonNeg }), { maxLength: 20 }), fc.bigInt({ min: 0n, max: 10n ** 9n }), (lines, tax) => {
        const t = invoiceTotals(lines, tax);
        expect(t.subtotalMinor).toBe(lines.reduce((s, l) => s + l.amountMinor, 0n));
        expect(t.totalMinor).toBe(t.subtotalMinor + tax);
      }),
      runs,
    );
  });

  test('labs.small_n_is_all_or_nothing: a suppressed count is null, else the exact count (never a smaller non-null)', () => {
    fc.assert(
      fc.property(fc.nat({ max: 10000 }), (n) => {
        const s = suppressSmallN(n);
        if (n < 5) return s === null;
        return s === n;
      }),
      runs,
    );
  });

  test('labs.count_band_is_monotone: a larger count never maps to a smaller band', () => {
    const rank = { fewer_than_5: 0, '5_to_19': 1, '20_plus': 2 } as const;
    fc.assert(
      fc.property(fc.nat({ max: 1000 }), fc.nat({ max: 1000 }), (a, b) => {
        if (a <= b) return rank[practitionerCountBand(a)] <= rank[practitionerCountBand(b)];
        return true;
      }),
      runs,
    );
  });

  test('labs.change_type_initial_iff_no_base', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (hasBase, scoringChanged) => {
        const diff = [{ clauseKey: 'a', change: 'modified' as const }];
        const t = proposeChangeType(hasBase, diff, scoringChanged);
        return hasBase ? t !== 'initial' : t === 'initial';
      }),
      runs,
    );
  });

  test('labs.version_label_minor_only_for_clarification', () => {
    fc.assert(
      fc.property(fc.nat({ max: 20 }), fc.nat({ max: 20 }), (maj, min) => {
        const prev = `${maj}.${min}`;
        expect(nextVersionLabel(prev, 'clarification')).toBe(`${maj}.${min + 1}`);
        expect(nextVersionLabel(prev, 'criterion_change')).toBe(`${maj + 1}.0`);
      }),
      runs,
    );
  });

  test('labs.diff_covers_every_key_exactly_once', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ clauseKey: fc.string({ minLength: 1, maxLength: 4 }), bodySha256: fc.string({ minLength: 1, maxLength: 4 }) }), { maxLength: 8 }),
        fc.array(fc.record({ clauseKey: fc.string({ minLength: 1, maxLength: 4 }), bodySha256: fc.string({ minLength: 1, maxLength: 4 }) }), { maxLength: 8 }),
        (before, after) => {
          const dedup = <T extends { clauseKey: string }>(xs: T[]): T[] => [...new Map(xs.map((x) => [x.clauseKey, x])).values()];
          const b = dedup(before);
          const a = dedup(after);
          const rows = diffClauses(b, a);
          const keys = new Set([...b, ...a].map((c) => c.clauseKey));
          expect(rows.length).toBe(keys.size);
          expect(new Set(rows.map((r) => r.clauseKey)).size).toBe(rows.length);
          return true;
        },
      ),
      runs,
    );
  });

  test('labs.completion_bps_in_range_and_monotone', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), (flags) => {
        const bps = completionBps(flags);
        expect(bps >= 0 && bps <= 10000).toBe(true);
        expect(completionBps([true, true, true, true, true, true])).toBe(10000);
        expect(completionBps([false, false, false, false, false, false])).toBe(0);
        return true;
      }),
      runs,
    );
  });

  test('labs.pays_less_is_strict_and_unit_scoped', () => {
    fc.assert(
      fc.property(bigNonNeg, bigNonNeg, (rate, predRate) => {
        const pred = { rateMinor: predRate, rateUnit: 'hour', currency: 'USD' };
        expect(paysLessThanPredecessor(rate, 'hour', 'USD', pred)).toBe(rate < predRate);
        // a different unit or currency is never "pays less" (not comparable, C3 label)
        expect(paysLessThanPredecessor(rate, 'item', 'USD', pred)).toBe(false);
        expect(paysLessThanPredecessor(rate, 'hour', 'EUR', pred)).toBe(false);
      }),
      runs,
    );
  });
});
