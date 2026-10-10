/**
 * Invariants of the dispatcher's two pure rules (37 §14). The dispatcher's correctness rests on these: a slot is
 * claimed once and `next_due_at` always moves forward, or a schedule either stalls or fires twice.
 */
import fc from 'fast-check';
import { expect, test } from 'vitest';
import { firesAt, nextFireAfter, slotKey } from '../../src/domain/cron';

const EXPRESSIONS = ['* * * * *', '*/5 * * * *', '*/10 * * * *', '*/15 * * * *', '13 * * * *', '7 * * * *', '17 2 * * *', '11 0 * * *', '43 0 * * *', '29 1 * * *', '3 5 * * 0', '0 8 * * *'];
// 2026-01-01 to 2030-01-01, so a yearly expression is still inside the four-year search window.
const instants = fc.integer({ min: Date.parse('2026-01-01T00:00:00Z'), max: Date.parse('2029-01-01T00:00:00Z') });

test('platform.cron_next_fire_is_always_in_the_future: next_due_at never stalls on the slot it just fired', () => {
  fc.assert(
    fc.property(fc.constantFrom(...EXPRESSIONS), instants, (expression, from) => {
      const next = nextFireAfter(expression, from);
      expect(next).not.toBeNull();
      expect(next as number).toBeGreaterThan(from);
    }),
    { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) },
  );
});

test('platform.cron_next_fire_is_idempotent_within_a_minute: two ticks in one minute resolve to one slot', () => {
  fc.assert(
    fc.property(fc.constantFrom(...EXPRESSIONS), instants, fc.integer({ min: 0, max: 59 }), (expression, from, seconds) => {
      const minute = Math.floor(from / 60_000) * 60_000;
      const a = nextFireAfter(expression, minute);
      const b = nextFireAfter(expression, minute + seconds * 1000);
      // Any instant inside the same minute has the same next slot, so a retried tick cannot skip one.
      expect(b).toBe(a);
    }),
    { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) },
  );
});

test('platform.cron_fires_at_its_own_next_slot: the slot the parser names is a slot the parser recognises', () => {
  fc.assert(
    fc.property(fc.constantFrom(...EXPRESSIONS), instants, (expression, from) => {
      const next = nextFireAfter(expression, from) as number;
      expect(firesAt(expression, next)).toBe(true);
    }),
    { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) },
  );
});

test('platform.cron_slot_key_is_one_per_job_minute', () => {
  fc.assert(
    fc.property(fc.constantFrom('platform.sweep_clocks', 'iam.expire_grants', 'pay.prepare_pay_run'), instants, fc.integer({ min: 0, max: 59_999 }), (job, from, withinMinute) => {
      const minute = Math.floor(from / 60_000) * 60_000;
      expect(slotKey(job, minute + withinMinute)).toBe(slotKey(job, minute));
      expect(slotKey(job, minute + 60_000)).not.toBe(slotKey(job, minute));
    }),
    { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) },
  );
});
