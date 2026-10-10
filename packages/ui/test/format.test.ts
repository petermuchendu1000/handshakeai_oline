import { describe, expect, it } from 'vitest';
import {
  currencyDigits,
  formatBps,
  formatDate,
  formatDuration,
  formatEstimate,
  formatMoney,
  minorToDecimalString,
  parseMinor,
} from '../src/product/format';

describe('money from integer minor units', () => {
  it('uses each currency’s own minor digits', () => {
    expect(currencyDigits('GBP')).toBe(2);
    expect(currencyDigits('JPY')).toBe(0);
    expect(currencyDigits('KWD')).toBe(3);
  });

  it('formats exactly, without floats', () => {
    expect(formatMoney(123456n, 'GBP')).toBe('£1,234.56');
    expect(formatMoney('5', 'GBP')).toBe('£0.05');
    expect(formatMoney('0', 'USD', { locale: 'en-US' })).toBe('$0.00');
    expect(formatMoney('1234', 'JPY')).toBe('JP¥1,234');
    expect(formatMoney('1234', 'KWD', { currencyDisplay: 'code' })).toMatch(/KWD\s?1\.234/);
    // Beyond Number.MAX_SAFE_INTEGER: still exact.
    expect(formatMoney('900719925474099312', 'EUR')).toBe('€9,007,199,254,740,993.12');
  });

  it('rejects negative amounts and non-integer strings', () => {
    expect(() => formatMoney(-1n, 'GBP')).toThrow(RangeError);
    expect(() => parseMinor('12.5')).toThrow(RangeError);
    expect(() => formatMoney('100', 'gbp')).toThrow(RangeError);
  });

  it('converts minor units to decimal strings', () => {
    expect(minorToDecimalString(7n, 2)).toBe('0.07');
    expect(minorToDecimalString(100n, 0)).toBe('100');
    expect(minorToDecimalString(-1234n, 3)).toBe('-1.234');
  });
});

describe('other formats', () => {
  it('formats basis points as percent', () => {
    expect(formatBps('9420')).toBe('94.2%');
    expect(formatBps(1230)).toBe('12.3%');
  });
  it('formats durations and estimate ranges (never a single number unless equal)', () => {
    expect(formatDuration(14 * 60)).toBe('14 min');
    expect(formatDuration(72 * 60)).toBe('1 h 12 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatEstimate(720, 1080)).toBe('12–18 min');
    expect(formatEstimate(600, 600)).toBe('about 10 min');
    expect(() => formatDuration(-1)).toThrow(RangeError);
  });
  it('writes dates out in full, in UTC by default', () => {
    expect(formatDate('2026-10-08')).toBe('8 Oct 2026');
    expect(formatDate('2026-10-16T09:12:00Z', { long: true })).toBe('Friday 16 October 2026');
    expect(() => formatDate('not a date')).toThrow(RangeError);
  });
  /**
   * A zone `Intl` cannot resolve throws `RangeError`, and this runs on server-rendered pages — one stale
   * stored zone used to take out a whole page for the one person who had it. A date in the wrong zone is a
   * small wrong answer; a page that will not render is a large one.
   */
  it('falls back to UTC rather than throwing on a zone Intl cannot resolve', () => {
    expect(() => formatDate('2026-10-08', { timeZone: 'Europe/Kyiv_Oblast' })).not.toThrow();
    expect(formatDate('2026-10-08', { timeZone: 'Europe/Kyiv_Oblast' })).toBe('8 Oct 2026');
    expect(formatDate('2026-10-08T23:30:00Z', { timeZone: 'Pacific/Auckland' })).toBe('9 Oct 2026');
  });
});
