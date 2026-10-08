import { describe, expect, it } from 'vitest';
import { ConfigInvalidError, parseServerEnv } from '@/server/env';

describe('server env schema (33 §4.3)', () => {
  it('accepts a minimal valid environment', () => {
    expect(parseServerEnv({ ENVIRONMENT: 'staging', RELEASE_SHA: '3f2c1ab' })).toMatchObject({
      ENVIRONMENT: 'staging',
      RELEASE_SHA: '3f2c1ab',
    });
  });

  it('rejects invalid configuration naming variables but not values', () => {
    try {
      parseServerEnv({ ENVIRONMENT: 'prod', RELEASE_SHA: 'secret-value!' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigInvalidError);
      const e = error as ConfigInvalidError;
      expect(e.code).toBe('CONFIG_INVALID');
      expect([...e.variables].sort()).toEqual(['ENVIRONMENT', 'RELEASE_SHA']);
      expect(e.message).not.toContain('secret-value');
    }
  });
});
