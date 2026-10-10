/**
 * The Ledger figure type is owned by `@pantheons/contracts/ledger` (`ledgerFigureSchema`, 20 §4.7) and used by
 * `@pantheons/ui` as `LedgerFigureData`. This test is the guard that the two stay the same contract: assignable in
 * both directions at compile time, and every sample the gallery renders parsed by the authoritative schema at run
 * time, so a figure the UI accepts is a figure `ledger.GetLedgerFigure` can actually return.
 */
import { ledgerFigureSchema, type LedgerFigure } from '@pantheons/contracts/ledger';
import { describe, expect, test } from 'vitest';
import { sampleFigures } from '../src/gallery/samples';
import { formatLedgerValue, isStale, isSuppressed, type LedgerFigureData } from '../src/index';

/** Compile-time assignability in both directions (a one-way check would miss a widened UI type). */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const bothWays: Exact<LedgerFigureData, LedgerFigure> = true;

describe('LedgerFigureData is the contract type (20 §4.7)', () => {
  test('the UI type and the contract type are mutually assignable', () => {
    expect(bothWays).toBe(true);
    const fromContract: LedgerFigure = { ...sampleFigures['count']! };
    const toUi: LedgerFigureData = fromContract;
    const backToContract: LedgerFigure = toUi;
    expect(backToContract.key).toBe(fromContract.key);
  });

  test('every gallery sample parses against ledgerFigureSchema', () => {
    const keys = Object.keys(sampleFigures);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      const parsed = ledgerFigureSchema.safeParse(sampleFigures[k]);
      expect(parsed.success, `${k}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues)}`).toBe(true);
    }
  });

  test('the UI helpers accept a value parsed by the contract schema', () => {
    const parsed = ledgerFigureSchema.parse(sampleFigures['count']);
    expect(isSuppressed(parsed)).toBe(false);
    expect(isStale(parsed, new Date(parsed.asOf ?? parsed.period.end))).toBe(false);
    expect(formatLedgerValue(parsed.value)).not.toBeNull();
  });
});
