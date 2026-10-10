/**
 * The cron parser the minute dispatcher depends on (26 §4.4). A schedule that silently never fires is the exact
 * failure 26 §7's heartbeats exist to prevent, so an expression this parser cannot read is an error, never a
 * quiet "no next time".
 */
import { describe, expect, test } from 'vitest';
import { CronInvalidError, firesAt, nextFireAfter, parseCron, slotKey } from '../../src/domain/cron';

const at = (iso: string) => Date.parse(iso);

describe('platform.cron.parses the catalogue', () => {
  test('every expression module 26 declares is parsable', () => {
    for (const expression of ['* * * * *', '*/5 * * * *', '17 2 * * *', '13 * * * *', '11 0 * * *', '43 0 * * *', '29 1 * * *', '7 * * * *', '7 9 1 11 *', '3 5 * * 0', '0 8 * * *', '30 3 * * *', '*/10 * * * *', '*/15 * * * *', '23 * * * *', '41 3 * * *', '37 * * * *', '53 6 * * *']) {
      expect(() => parseCron(expression), expression).not.toThrow();
      expect(nextFireAfter(expression, at('2026-10-10T00:00:00Z')), expression).not.toBeNull();
    }
  });

  test('a field out of range, a wrong field count and a bad step are all refused', () => {
    expect(() => parseCron('60 * * * *')).toThrow(CronInvalidError);
    expect(() => parseCron('* * * *')).toThrow(CronInvalidError);
    expect(() => parseCron('*/0 * * * *')).toThrow(CronInvalidError);
    expect(() => parseCron('5-1 * * * *')).toThrow(CronInvalidError);
  });
});

describe('platform.cron.next fire time', () => {
  test('every minute advances by exactly one minute', () => {
    expect(nextFireAfter('* * * * *', at('2026-10-10T09:14:30Z'))).toBe(at('2026-10-10T09:15:00Z'));
  });

  test('a five-minute schedule lands on the next multiple, not five minutes later', () => {
    expect(nextFireAfter('*/5 * * * *', at('2026-10-10T09:14:00Z'))).toBe(at('2026-10-10T09:15:00Z'));
    expect(nextFireAfter('*/5 * * * *', at('2026-10-10T09:15:00Z'))).toBe(at('2026-10-10T09:20:00Z'));
  });

  test('a daily schedule rolls to the next day once its minute has passed', () => {
    expect(nextFireAfter('17 2 * * *', at('2026-10-10T02:17:00Z'))).toBe(at('2026-10-11T02:17:00Z'));
    expect(nextFireAfter('17 2 * * *', at('2026-10-10T01:00:00Z'))).toBe(at('2026-10-10T02:17:00Z'));
  });

  test('a day-of-week schedule picks the right weekday', () => {
    // 3 5 * * 0 is Sunday 05:03 UTC; 11 Oct 2026 is a Sunday.
    expect(nextFireAfter('3 5 * * 0', at('2026-10-10T00:00:00Z'))).toBe(at('2026-10-11T05:03:00Z'));
  });

  test('a yearly schedule is found without iterating minute by minute for a year', () => {
    expect(nextFireAfter('7 9 1 11 *', at('2026-10-10T00:00:00Z'))).toBe(at('2026-11-01T09:07:00Z'));
  });

  test('an impossible date never fires rather than firing on the wrong day', () => {
    expect(nextFireAfter('0 0 30 2 *', at('2026-01-01T00:00:00Z'))).toBeNull();
  });

  test('day-of-month and day-of-week are ORed, as cron has always done', () => {
    // 1st of the month OR a Monday: 12 Oct 2026 is a Monday, so the 12th fires even though it is not the 1st.
    expect(nextFireAfter('0 0 1 * 1', at('2026-10-09T00:00:00Z'))).toBe(at('2026-10-12T00:00:00Z'));
  });
});

describe('platform.cron.slot keys', () => {
  test('firesAt agrees with nextFireAfter', () => {
    expect(firesAt('*/5 * * * *', at('2026-10-10T09:15:00Z'))).toBe(true);
    expect(firesAt('*/5 * * * *', at('2026-10-10T09:16:00Z'))).toBe(false);
  });

  test('the slot key is the job and its due minute, so two ticks in one minute claim one slot', () => {
    expect(slotKey('platform.sweep_clocks', at('2026-10-10T09:15:42Z'))).toBe('platform.sweep_clocks@2026-10-10T09:15Z');
    expect(slotKey('platform.sweep_clocks', at('2026-10-10T09:15:00Z'))).toBe(slotKey('platform.sweep_clocks', at('2026-10-10T09:15:59Z')));
  });
});
