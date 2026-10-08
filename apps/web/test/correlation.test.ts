import { describe, expect, it } from 'vitest';
import { isUuidV7, uuidV7 } from '@/server/correlation';

describe('correlation IDs (33 §8.3)', () => {
  it('produces RFC 9562 version-7 UUIDs', () => {
    for (let i = 0; i < 100; i += 1) expect(isUuidV7(uuidV7())).toBe(true);
  });

  it('encodes the millisecond timestamp in the first 48 bits', () => {
    const ms = Date.UTC(2026, 9, 8, 12, 0, 0, 123);
    const id = uuidV7(ms, new Uint8Array(10));
    expect(parseInt(id.replace(/-/g, '').slice(0, 12), 16)).toBe(ms);
    expect(id).toBe(`${ms.toString(16).padStart(12, '0').replace(/^(.{8})(.{4})$/, '$1-$2')}-7000-8000-000000000000`);
  });

  it('sorts by time', () => {
    const a = uuidV7(1_000);
    const b = uuidV7(2_000);
    expect(a < b).toBe(true);
  });
});
