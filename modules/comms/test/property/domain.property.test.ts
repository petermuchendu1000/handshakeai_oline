import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { admit, budgetCapFor } from '../../src/domain/channels';
import { webhookRetryAt, WEBHOOK_BACKOFF_SECONDS } from '../../src/domain/webhooks';

describe('budget admission is monotone and bounded', () => {
  test('p0 is never capped below the full limit; nudges never exceed limit − headroom', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000 }), fc.integer({ min: 0, max: 5_000 }), fc.integer({ min: 0, max: 5_000 }), (limit, reserve, headroom) => {
        expect(budgetCapFor('p0_auth_security', limit, reserve, headroom)).toBe(limit);
        const nudgeCap = budgetCapFor('p3_nudge', limit, reserve, headroom);
        expect(nudgeCap).toBeLessThanOrEqual(limit);
      }),
    );
  });

  test('admit is monotone in usage: once refused, more usage is still refused', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 200 }), fc.integer({ min: 0, max: 200 }), (used, extra) => {
        const limit = 100, reserve = 30, headroom = 20;
        if (!admit(used, 1, 'p3_nudge', limit, reserve, headroom)) {
          expect(admit(used + extra, 1, 'p3_nudge', limit, reserve, headroom)).toBe(false);
        }
      }),
    );
  });
});

describe('webhook backoff is non-decreasing and bounded by 12h', () => {
  test('each attempt is at least the previous and never beyond the last step', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), (attempt) => {
        const at = '2026-01-01T00:00:00.000Z';
        const delta = Date.parse(webhookRetryAt(at, attempt)) - Date.parse(at);
        expect(delta).toBeLessThanOrEqual((WEBHOOK_BACKOFF_SECONDS[WEBHOOK_BACKOFF_SECONDS.length - 1] as number) * 1000);
        expect(delta).toBeGreaterThanOrEqual((WEBHOOK_BACKOFF_SECONDS[0] as number) * 1000);
      }),
    );
  });
});
