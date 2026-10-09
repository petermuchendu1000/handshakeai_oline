/** Algebraic properties of IAM's pure rules (L2, fast-check; 33 §7.4). */
import { addSeconds, compareInstants, instant, instantFromEpochMs } from '@pantheons/kernel';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { maskEmail } from '../../src/domain/email';
import { safeNextPath } from '../../src/domain/next-path';
import { sessionExpiryAtStart } from '../../src/domain/session-policy';
import { registerAttempt, type ThrottleState } from '../../src/domain/throttle';

describe('properties', () => {
  test('iam.mask_reveals_only_first_character_and_domain', () => {
    fc.assert(
      fc.property(fc.emailAddress(), (email) => {
        const masked = maskEmail(email.toLowerCase());
        const domain = email.toLowerCase().slice(email.lastIndexOf('@'));
        expect(masked).toBe(`${email[0]?.toLowerCase()}••••${domain}`);
      }),
    );
  });

  test('iam.next_path_never_leaves_the_origin', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (raw) => {
        const next = safeNextPath(raw);
        if (next === null) return;
        expect(next.startsWith('/')).toBe(true);
        expect(next.startsWith('//')).toBe(false);
        expect(next.includes('\\')).toBe(false);
      }),
    );
  });

  test('iam.throttle_never_allows_more_than_limit_per_window', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 1, max: 3600 }), fc.array(fc.integer({ min: 0, max: 600 }), { maxLength: 60 }), (limit, windowSeconds, gaps) => {
        let state: ThrottleState | null = null;
        let now = instant('2026-10-16T09:00:00.000Z');
        let allowedInWindow = 0;
        let windowStart: string | null = null;
        for (const gap of gaps) {
          now = addSeconds(now, gap);
          const d = registerAttempt(state, { limit, windowSeconds }, now);
          if (d.next.windowStartedAt !== windowStart) {
            windowStart = d.next.windowStartedAt;
            allowedInWindow = 0;
          }
          if (d.allowed) allowedInWindow += 1;
          expect(allowedInWindow).toBeLessThanOrEqual(limit);
          if (!d.allowed) expect(compareInstants(d.retryAt as never, now)).toBe(1);
          state = d.next;
        }
      }),
    );
  });

  test('iam.idle_expiry_never_after_absolute_expiry', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4_000_000_000_000 }), fc.integer({ min: 1, max: 72 }), fc.integer({ min: 1, max: 60 }), (ms, idle, days) => {
        const e = sessionExpiryAtStart('app', instantFromEpochMs(ms), { practitionerIdleHours: idle, practitionerMaxDays: days, opsMaxHours: 8, labMaxHours: 12 });
        expect(compareInstants(e.idleExpiresAt, e.absoluteExpiresAt)).toBeLessThanOrEqual(0);
      }),
    );
  });
});
