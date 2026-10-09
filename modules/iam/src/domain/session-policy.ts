/**
 * Session lifetimes per host (10 §4.3 item 3; 35 R-084 build defaults; D-12 owns the values, read as
 * parameters). Practitioners: idle sliding window plus an absolute cap. Ops: absolute only (8 h). Labs: the org
 * policy's `session_max_hours`, else `iam.lab_session_max_hours`. Pure.
 */
import { addSeconds, compareInstants, secondsBetween, type Instant } from '@pantheons/kernel';
import type { SignInHost } from './hosts';

export interface SessionPolicyValues {
  readonly practitionerIdleHours: number;
  readonly practitionerMaxDays: number;
  readonly opsMaxHours: number;
  readonly labMaxHours: number;
}

export interface SessionExpiry {
  readonly idleExpiresAt: Instant;
  readonly absoluteExpiresAt: Instant;
  /** Sliding sessions can be extended (ExtendSession, S-10 "Stay signed in"). */
  readonly sliding: boolean;
}

const HOUR = 3600;

export function sessionExpiryAtStart(host: SignInHost, startedAt: Instant, policy: SessionPolicyValues): SessionExpiry {
  switch (host) {
    case 'app': {
      const absolute = addSeconds(startedAt, policy.practitionerMaxDays * 24 * HOUR);
      const idle = addSeconds(startedAt, policy.practitionerIdleHours * HOUR);
      return { idleExpiresAt: earlier(idle, absolute), absoluteExpiresAt: absolute, sliding: true };
    }
    case 'ops': {
      const absolute = addSeconds(startedAt, policy.opsMaxHours * HOUR);
      return { idleExpiresAt: absolute, absoluteExpiresAt: absolute, sliding: false };
    }
    case 'labs': {
      const absolute = addSeconds(startedAt, policy.labMaxHours * HOUR);
      return { idleExpiresAt: absolute, absoluteExpiresAt: absolute, sliding: false };
    }
  }
}

/** The sliding idle expiry after activity at `now`, never past the absolute cap. */
export function slideIdleExpiry(now: Instant, absoluteExpiresAt: Instant, idleHours: number): Instant {
  return earlier(addSeconds(now, idleHours * HOUR), absoluteExpiresAt);
}

/** Whether a request should write `last_seen_at` (at most every `iam.session_touch_seconds`, 10 §4.3 item 3). */
export function shouldTouch(lastSeenAt: Instant, now: Instant, touchSeconds: number): boolean {
  return secondsBetween(lastSeenAt, now) >= touchSeconds;
}

function earlier(a: Instant, b: Instant): Instant {
  return compareInstants(a, b) <= 0 ? a : b;
}
