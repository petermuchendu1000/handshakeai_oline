import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { PREFIXES, decodeBigInt, encodeBigInt, formatTypedId, parseTypedId, type TypedIdPrefix } from '../../src/index';

const prefixes = [...PREFIXES.keys()] as TypedIdPrefix[];
const prefixArb = fc.constantFrom(...prefixes);

function randomCase(text: string, flips: boolean[]): string {
  return [...text].map((ch, i) => (flips[i % flips.length] ? ch.toLowerCase() : ch.toUpperCase())).join('');
}

describe('platform.typed_id_round_trip', () => {
  test('platform.typed_id_round_trip: parseTypedId(formatTypedId(prefix, uuid)) = uuid, case-insensitive input', () => {
    fc.assert(
      fc.property(prefixArb, fc.uuid({ version: [1, 2, 3, 4, 5, 6, 7, 8] }), fc.array(fc.boolean(), { minLength: 1, maxLength: 32 }), (prefix, uuid, flips) => {
        const id = formatTypedId(prefix, uuid);
        const parsed = parseTypedId(randomCase(id, flips), prefix);
        expect(parsed?.uuid).toBe(uuid.toLowerCase());
        expect(parsed?.canonical).toBe(id);
      }),
    );
  });

  test('Crockford encoding of any 128-bit value round-trips in 26 characters', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: (1n << 128n) - 1n }), (n) => {
        const text = encodeBigInt(n, 26);
        expect(text).toHaveLength(26);
        expect(decodeBigInt(text)).toBe(n);
      }),
    );
  });

  test('typed IDs sort like their UUIDs (time-ordered cursors, 00 §3.1)', () => {
    fc.assert(
      fc.property(fc.uuid(), fc.uuid(), (a, b) => {
        const ia = formatTypedId('itm', a);
        const ib = formatTypedId('itm', b);
        expect(ia < ib).toBe(a.toLowerCase() < b.toLowerCase());
      }),
    );
  });
});
