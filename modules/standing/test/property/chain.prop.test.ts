import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { addDays, commitmentsCanonical, daysToSeal, jcs, utcDay } from '../../src/domain/chain';
import { newExclusions } from '../../src/domain/conflicts';
import { concat, der, parseDer } from '../../src/domain/timestamping';

const runs = { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) };
const json: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof({ depthSize: 'small' }, fc.constant(null), fc.boolean(), fc.integer(), fc.double({ noNaN: true, noDefaultInfinity: true }), fc.string(), fc.array(tie('value'), { maxLength: 4 }), fc.dictionary(fc.string(), tie('value'), { maxKeys: 4 })),
})).value;

describe('chain properties', () => {
  test('standing.jcs_is_key_order_independent: JCS of an object does not depend on key insertion order and parses back', () => {
    fc.assert(fc.property(fc.dictionary(fc.string(), json, { maxKeys: 6 }), (obj) => {
      const reversed = Object.fromEntries(Object.entries(obj).reverse());
      expect(jcs(reversed)).toBe(jcs(obj));
      expect(JSON.parse(jcs(obj))).toEqual(JSON.parse(JSON.stringify(obj)));
    }), runs);
  });
  test('standing.seal_never_seals_an_unfinished_day: every day sealed ended at least the grace ago, contiguous, after the last sealed', () => {
    fc.assert(fc.property(fc.integer({ min: Date.parse('2026-01-01'), max: Date.parse('2027-12-31') }), fc.integer({ min: 0, max: 120 }), fc.integer({ min: 1, max: 40 }), (nowMs, grace, back) => {
      const last = addDays(utcDay(nowMs), -back);
      const days = daysToSeal({ lastSealed: last, earliestDrDay: null, nowMs, graceMinutes: grace, max: 31 });
      days.forEach((d, i) => {
        expect(Date.parse(`${addDays(d, 1)}T00:00:00Z`) + grace * 60_000).toBeLessThanOrEqual(nowMs);
        expect(d).toBe(addDays(last, i + 1));
      });
    }), runs);
  });
  test('standing.commitments_canonical_is_sorted_and_stable', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 22 })), (ns) => {
      const c = commitmentsCanonical(ns.map((n) => `C${n}`));
      expect(c).toBe([...ns].sort((a, b) => a - b).map((n) => `C${n}`).join(','));
    }), runs);
  });
  test('standing.exclusions_only_grow: new exclusions never repeat a recorded (user, rule) pair', () => {
    const fact = fc.record({ userId: fc.constantFrom('u1', 'u2', 'u3'), rule: fc.constantFrom('is_subject', 'declared_conflict', 'decided_earlier_level') as fc.Arbitrary<'is_subject'> });
    fc.assert(fc.property(fc.array(fact), fc.array(fact), (existing, facts) => {
      const added = newExclusions(existing, facts);
      const keys = new Set(existing.map((e) => `${e.userId}:${e.rule}`));
      for (const a of added) {
        expect(keys.has(`${a.userId}:${a.rule}`)).toBe(false);
        keys.add(`${a.userId}:${a.rule}`);
      }
    }), runs);
  });
  test('standing.der_round_trips: DER TLVs of any length parse back to the same content', () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 600 }), (bytes) => {
      const node = parseDer(der(0x30, concat(der(0x04, bytes))));
      expect(Array.from(node.children[0]?.value ?? [])).toEqual(Array.from(bytes));
    }), runs);
  });
});
