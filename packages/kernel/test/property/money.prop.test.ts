import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { money } from '../../src/index';

const rate = fc.bigInt({ min: 0n, max: 10n ** 9n });
const seconds = fc.bigInt({ min: 0n, max: 10n ** 7n });
const amount = fc.bigInt({ min: 0n, max: 10n ** 15n });
const currency = fc.constantFrom('USD', 'GBP', 'EUR', 'JPY');

/** Reference rounding: exact quotient and remainder, half up. */
function referenceHalfUp(numerator: bigint, denominator: bigint): bigint {
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r * 2n >= denominator ? q + 1n : q;
}

describe('pay.money.hourly_amount_rounds_half_up', () => {
  test('pay.money.hourly_amount_rounds_half_up: amount = (rate × seconds + 1800) / 3600 in bigint, half up', () => {
    fc.assert(
      fc.property(rate, seconds, (r, s) => {
        const amount = money.amountForSeconds(r, s);
        expect(typeof amount).toBe('bigint');
        expect(amount).toBe((r * s + 1800n) / 3600n);
        expect(amount).toBe(referenceHalfUp(r * s, 3600n));
      }),
    );
  });

  test('pay.money.hourly_amount_rounds_half_up: a total is the sum of rounded lines, never a rounded sum', () => {
    fc.assert(
      fc.property(rate, fc.array(seconds, { maxLength: 20 }), currency, (r, lines, cur) => {
        const priced = lines.map((s) => money.priceSeconds(money.money(r, cur), s));
        const total = money.sum(priced, cur);
        expect(total.amountMinor).toBe(lines.reduce((acc, s) => acc + money.amountForSeconds(r, s), 0n));
      }),
    );
  });
});

describe('money helpers (00 §7.1)', () => {
  test('addition is commutative and associative; subtraction undoes addition', () => {
    fc.assert(
      fc.property(amount, amount, amount, currency, (a, b, c, cur) => {
        const [ma, mb, mc] = [money.money(a, cur), money.money(b, cur), money.money(c, cur)];
        expect(money.equals(money.add(ma, mb), money.add(mb, ma))).toBe(true);
        expect(money.equals(money.add(money.add(ma, mb), mc), money.add(ma, money.add(mb, mc)))).toBe(true);
        expect(money.equals(money.subtract(money.add(ma, mb), mb), ma)).toBe(true);
      }),
    );
  });

  test('amounts never go negative and currencies never mix', () => {
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        fc.pre(a < b);
        expect(() => money.subtract(money.money(a, 'USD'), money.money(b, 'USD'))).toThrow(money.MoneyError);
        expect(() => money.add(money.money(a, 'USD'), money.money(b, 'GBP'))).toThrow(money.MoneyError);
      }),
    );
  });

  test('JSON form round-trips as a decimal string', () => {
    fc.assert(
      fc.property(amount, currency, (a, cur) => {
        const m = money.money(a, cur);
        const json = money.toMoneyJson(m);
        expect(json.amount_minor).toBe(a.toString());
        expect(money.moneyJsonSchema.safeParse(json).success).toBe(true);
        expect(money.equals(money.fromMoneyJson(json), m)).toBe(true);
      }),
    );
  });

  test('basis points round half up and 10,000 bps is identity', () => {
    fc.assert(
      fc.property(amount, fc.integer({ min: 0, max: 100_000 }), (a, bps) => {
        const base = money.money(a, 'USD');
        expect(money.applyBps(base, bps).amountMinor).toBe(referenceHalfUp(a * BigInt(bps), 10_000n));
        expect(money.equals(money.applyBps(base, 10_000), base)).toBe(true);
      }),
    );
  });
});
