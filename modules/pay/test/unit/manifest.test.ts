import { SCHEMAS } from '@pantheons/kernel';
import { events } from '@pantheons/contracts/pay';
import { describe, expect, test } from 'vitest';
import { manifest } from '../../src/manifest';

describe('pay manifest', () => {
  test('names module 17 and its document', () => {
    expect(manifest.schema).toBe('pay');
    expect(SCHEMAS).toContain(manifest.schema);
    expect(manifest.moduleNumber).toBe(17);
  });

  test('publishes exactly the events its contract declares (31 §3)', () => {
    expect(manifest.publishes.map((e) => `${e.type}@${e.version}`)).toEqual(events.map((e) => `${e.type}@${e.version}`));
  });

  test('commands and queries are qualified with the module schema', () => {
    for (const c of manifest.commands) expect(c.name.startsWith('pay.')).toBe(true);
    for (const q of manifest.queries) expect(q.name.startsWith('pay.')).toBe(true);
  });
});
