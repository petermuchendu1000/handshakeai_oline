/** Algebraic properties of IAM's pure rules (L2, fast-check; 33 §7.4). */
import { addSeconds, compareInstants, instant, instantFromEpochMs } from '@pantheons/kernel';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { maskEmail } from '../../src/domain/email';
import { safeNextPath } from '../../src/domain/next-path';
import { sessionExpiryAtStart } from '../../src/domain/session-policy';
import { registerAttempt, type ThrottleState } from '../../src/domain/throttle';
import { closureBlockers, closureStatusFor } from '../../src/domain/closure';
import { canonicalPhoneCode, generatePhoneCode } from '../../src/domain/phone';
import { widensRequest } from '../../src/domain/staff-access';
import { stepUpWindowSeconds } from '../../src/domain/step-up';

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

describe('the rest of module 10 (10 §10.1 invariants as properties)', () => {
  test('iam.closure_never_scheduled_while_anything_is_owed_or_unknown (I-10-01)', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(fc.record({ owedMinor: fc.nat({ max: 100000 }).map(String), currency: fc.constantFrom('GBP', 'EUR', 'USD') }), { maxLength: 4 }),
        fc.array(fc.record({ amountMinor: fc.nat({ max: 100000 }).map(String), currency: fc.constantFrom('GBP', 'EUR') }), { maxLength: 2 }),
        fc.boolean(),
        fc.nat({ max: 5 }),
        (payAvailable, owed, holds, placementsAvailable, activeCount) => {
          const blockers = closureBlockers(
            { available: payAvailable, owed, holds: holds.map((h) => ({ ...h, accountReviewRef: null, reviewBy: null })), nextPayOn: null },
            { available: placementsAvailable, activeCount },
          );
          const status = closureStatusFor(blockers);
          const anythingOwed = owed.some((o) => Number(o.owedMinor) > 0) || holds.some((h) => Number(h.amountMinor) > 0);
          // A deletion is only ever scheduled when pay is known, nothing is owed, engagements are known and
          // there are none: every other combination blocks (C5, AP11).
          const mayProceed = payAvailable && !anythingOwed && placementsAvailable && activeCount === 0;
          expect(status === 'scheduled').toBe(mayProceed);
        },
      ),
    );
  });

  test('iam.step_up_window_never_exceeds_the_parameter (35 R-081)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3600 }), fc.option(fc.integer({ min: -10, max: 7200 }), { nil: null }), (configured, requested) => {
        const window = stepUpWindowSeconds(configured, requested);
        expect(window).toBeGreaterThan(0);
        expect(window).toBeLessThanOrEqual(configured);
      }),
    );
  });

  test('iam.narrowing_an_access_request_is_never_widening (C16)', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 4, maxLength: 4, unit: fc.constantFrom("a", "b", "c", "d", "e", "f", "0", "1") }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 1, max: 90 }),
        (ids, days) => {
          const requested = { clientScope: 'listed' as const, clientLabOrgIds: ids, fieldScope: 'all' as const, fieldIds: [], days };
          // Any subset of the listed tenants, for no more days, is a narrowing and must be allowed.
          for (let keep = 1; keep <= ids.length; keep += 1) {
            const candidate = { ...requested, clientLabOrgIds: ids.slice(0, keep), days: Math.max(1, days - 1) };
            expect(widensRequest(requested, candidate)).toBe(false);
          }
          // Client scope `all` is always wider than a listed scope.
          expect(widensRequest(requested, { ...requested, clientScope: 'all', clientLabOrgIds: [] })).toBe(true);
        },
      ),
    );
  });

  test('iam.a_phone_code_is_always_six_digits', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.9999999, noNaN: true }), (r) => {
        const code = generatePhoneCode(() => r);
        expect(code).toMatch(/^[0-9]{6}$/);
        expect(canonicalPhoneCode(code)).toBe(code);
      }),
    );
  });
});
