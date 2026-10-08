import { describe, expect, test } from 'vitest';
import {
  PREFIXES,
  PREFIX_REGISTRY,
  REF_CODE_PREFIXES,
  SCHEMAS,
  anyTypedId,
  formatAppealRef,
  formatDecisionRecordRef,
  formatInvoiceNumber,
  formatTypedId,
  newPseudonym,
  newRefCode,
  newRefereeId,
  newVerifyCode,
  parseRefCode,
  parseTypedId,
  parseVerifyCode,
  toUuid,
  typedId,
  uuidV7FromParts,
  uuidV7Timestamp,
  uuidVersion,
} from '../src/index';

const UUID = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55';

describe('platform.ids_prefixes_unique', () => {
  test('platform.ids_prefixes_unique: every typed-ID prefix is registered exactly once across the 17 owners', () => {
    const all = Object.values(PREFIX_REGISTRY).flatMap((entries) => Object.keys(entries));
    expect(new Set(all).size).toBe(all.length);
    expect(PREFIXES.size).toBe(all.length);
    expect(Object.keys(PREFIX_REGISTRY).sort()).toEqual([...SCHEMAS].sort());
  });

  test('platform.ids_prefixes_unique: prefixes are three lowercase letters, four only where declared (sowd, rail)', () => {
    for (const prefix of PREFIXES.keys()) {
      expect(prefix).toMatch(/^[a-z]{3,4}$/);
      if (prefix.length === 4) expect(['sowd', 'rail']).toContain(prefix);
    }
  });

  test('platform.ids_prefixes_unique: human reference-code prefixes are unique', () => {
    expect(new Set(REF_CODE_PREFIXES).size).toBe(REF_CODE_PREFIXES.length);
  });

  test('collisions settled by R-018 use the replacement prefixes', () => {
    expect(PREFIXES.get('inv')?.owner).toBe('labs');
    expect(PREFIXES.get('lmi')?.owner).toBe('iam');
    expect(PREFIXES.get('rst')?.owner).toBe('standing');
    expect(PREFIXES.get('rsm')?.owner).toBe('ledger');
    expect(PREFIXES.get('sgk')?.owner).toBe('platform');
  });
});

describe('typed IDs (00 §3.2)', () => {
  test('format is <prefix>_<26 Crockford chars> and lossless', () => {
    const id = formatTypedId('brf', UUID);
    expect(id).toMatch(/^brf_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(parseTypedId(id)?.uuid).toBe(UUID);
    expect(toUuid(id)).toBe(UUID);
    expect(toUuid(UUID.toUpperCase())).toBe(UUID);
  });

  test('parsing is case-insensitive and returns the canonical spelling', () => {
    const id = formatTypedId('stm', UUID);
    const parsed = parseTypedId(id.toLowerCase());
    expect(parsed?.canonical).toBe(id);
  });

  test('rejects unregistered prefixes, wrong expected prefix, bad bodies and overflow', () => {
    expect(() => formatTypedId('zzz' as never, UUID)).toThrow();
    expect(parseTypedId('zzz_01J9Z3K5QH8N4V2T7XW6YB0CDE')).toBeNull();
    expect(parseTypedId(formatTypedId('brf', UUID), 'stm')).toBeNull();
    expect(parseTypedId('brf_01J9Z3K5QH8N4V2T7XW6YB0CDU')).toBeNull(); // U is not Crockford
    expect(parseTypedId('brf_81J9Z3K5QH8N4V2T7XW6YB0CDE')).toBeNull(); // > 128 bits
    expect(parseTypedId('brf_01J9')).toBeNull();
  });

  test('zod schemas accept canonical IDs only', () => {
    const id = formatTypedId('run', UUID);
    expect(typedId('run').safeParse(id).success).toBe(true);
    expect(typedId('run').safeParse(formatTypedId('stm', UUID)).success).toBe(false);
    expect(anyTypedId.safeParse(id).success).toBe(true);
    expect(anyTypedId.safeParse(UUID).success).toBe(false);
  });

  test('UUIDv7 layout carries the timestamp, version 7 and variant 10', () => {
    const id = uuidV7FromParts(1_760_000_000_000, new Uint8Array(10).fill(0xff));
    expect(uuidVersion(id)).toBe(7);
    expect(uuidV7Timestamp(id)).toBe(1_760_000_000_000);
    expect(id[19]).toMatch(/[89ab]/);
  });
});

describe('human reference codes (00 §3.3)', () => {
  test('error and object references are <PREFIX>-<6 Crockford>', () => {
    expect(newRefCode('ERR')).toMatch(/^ERR-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(newRefCode('BR')).toMatch(/^BR-[0-9A-HJKMNP-TV-Z]{6}$/);
  });

  test('typed references are parsed case-insensitively with Crockford aliases', () => {
    expect(parseRefCode('br-7k2qma')?.canonical).toBe('BR-7K2QMA');
    expect(parseRefCode('AR-3XH9PO')?.canonical).toBe('AR-3XH9P0');
    expect(parseRefCode('XX-7K2QMA')).toBeNull();
  });

  test('verify codes are XXX-XXX-XXX and not case-sensitive (R-015)', () => {
    expect(newVerifyCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{3}-[0-9A-HJKMNP-TV-Z]{3}-[0-9A-HJKMNP-TV-Z]{3}$/);
    expect(parseVerifyCode('r7k-2qm-9xd')).toBe('R7K-2QM-9XD');
    expect(parseVerifyCode('R7K 2QM 9X')).toBeNull();
  });

  test('pseudonyms, Referee IDs, DR, appeal and invoice references', () => {
    expect(newPseudonym()).toMatch(/^P-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(newRefereeId()).toMatch(/^RF-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(formatDecisionRecordRef('2026-10-08', 4417)).toBe('DR-2026-10-08-004417');
    expect(formatAppealRef('AR-3XH9PQ', 1)).toBe('AR-3XH9PQ-R1');
    expect(formatInvoiceNumber(2026, 42)).toBe('INV-2026-000042');
    expect(() => formatDecisionRecordRef('2026-10-08', 0)).toThrow();
  });
});
