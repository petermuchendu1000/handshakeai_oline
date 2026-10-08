import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { integrationConfig, unitConfig } from '../index.js';

describe('vitest-config', () => {
  test('unit preset excludes integration tests and loads the fast-check setup', () => {
    const config = unitConfig();
    expect(config.test?.exclude).toContain('**/*.int.test.ts');
    expect(config.test?.setupFiles).toHaveLength(1);
  });

  test('integration preset only includes *.int.test.ts', () => {
    expect(integrationConfig().test?.include).toEqual(['test/**/*.int.test.ts']);
  });

  test('fast-check global numRuns comes from FC_NUM_RUNS (default 100)', () => {
    const expected = Number.parseInt(process.env['FC_NUM_RUNS'] ?? '100', 10);
    expect(fc.readConfigureGlobal().numRuns).toBe(expected);
  });
});
