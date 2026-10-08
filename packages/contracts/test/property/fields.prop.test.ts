import fc from 'fast-check';
import { PREFIXES, formatTypedId, type TypedIdPrefix } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import * as f from '../../src/shared/fields';
import { PayStatementPublished } from '../../src/pay';

const prefix = fc.constantFrom(...([...PREFIXES.keys()] as TypedIdPrefix[]));

describe('shared payload fields (00 §6, §7)', () => {
  test('entityId accepts every typed ID and every UUID, and nothing else of the same shape', () => {
    fc.assert(
      fc.property(prefix, fc.uuid(), (p, uuid) => {
        expect(f.entityId.safeParse(formatTypedId(p, uuid)).success).toBe(true);
        expect(f.entityId.safeParse(uuid).success).toBe(true);
        expect(f.entityId.safeParse(`zzz_${formatTypedId(p, uuid).split('_')[1]}`).success).toBe(false);
      }),
    );
  });

  test('instants, civil dates, minor units and hashes', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date('2000-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z'), noInvalidDate: true }), fc.bigInt({ min: 0n, max: 10n ** 18n }), (d, n) => {
        expect(f.instant.safeParse(d.toISOString()).success).toBe(true);
        expect(f.civilDate.safeParse(d.toISOString().slice(0, 10)).success).toBe(true);
        expect(f.minorUnits.safeParse(n.toString()).success).toBe(true);
        expect(f.minorUnits.safeParse(`-${n + 1n}`).success).toBe(false);
      }),
    );
    expect(f.sha256.safeParse('a'.repeat(64)).success).toBe(true);
    expect(f.sha256.safeParse('A'.repeat(64)).success).toBe(false);
  });

  test('a generated event payload parses with its published schema (pay.statement.published)', () => {
    fc.assert(
      fc.property(fc.uuid(), fc.uuid(), (s, c) => {
        const payload = { statement_id: formatTypedId('stm', s), ref: 'ST-7K2QMA', cycle_id: formatTypedId('cyc', c), net: { amount_minor: '124000', currency: 'USD' }, scheduled_pay_on: '2026-10-23' };
        expect(PayStatementPublished.payload.safeParse(payload).success).toBe(true);
      }),
    );
  });
});
