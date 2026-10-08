import { SCHEMAS } from '@pantheons/kernel';
import { events } from '@pantheons/contracts/platform';
import { describe, expect, test } from 'vitest';
import { manifest } from '../../src/manifest';

describe('platform manifest', () => {
  test('names module 26 and its document', () => {
    expect(manifest.schema).toBe('platform');
    expect(SCHEMAS).toContain(manifest.schema);
    expect(manifest.moduleNumber).toBe(26);
  });

  test('publishes exactly the events its contract declares (31 §3)', () => {
    expect(manifest.publishes.map((e) => `${e.type}@${e.version}`)).toEqual(events.map((e) => `${e.type}@${e.version}`));
  });

  test('commands and queries are qualified with the module schema', () => {
    for (const c of manifest.commands) expect(c.name.startsWith('platform.')).toBe(true);
    for (const q of manifest.queries) expect(q.name.startsWith('platform.')).toBe(true);
  });
});
