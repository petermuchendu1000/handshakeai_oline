/**
 * Auth throttles (10 §2.2 auth_throttles, §4.1 step 1; 35 R-088): a fixed window per key. When the window's
 * attempts exceed the limit the key locks until the window ends, and the response carries that absolute time
 * (S-01 "try again at 14:32", P5: a time, never a countdown). Pure: state in, state out.
 */
import { addSeconds, compareInstants, type Instant } from '@pantheons/kernel';

export interface ThrottleState {
  readonly windowStartedAt: Instant;
  readonly attemptCount: number;
  readonly lockedUntil: Instant | null;
}

export interface ThrottlePolicy {
  /** Attempts allowed per window (a parameter, never a literal: 00 §12.3). */
  readonly limit: number;
  readonly windowSeconds: number;
}

export interface ThrottleDecision {
  readonly allowed: boolean;
  readonly next: ThrottleState;
  /** When blocked: the earliest instant a new attempt is accepted. */
  readonly retryAt: Instant | null;
}

export function registerAttempt(previous: ThrottleState | null, policy: ThrottlePolicy, now: Instant): ThrottleDecision {
  if (!Number.isInteger(policy.limit) || policy.limit < 1) throw new RangeError('Throttle limit must be a positive integer');
  if (!Number.isInteger(policy.windowSeconds) || policy.windowSeconds < 1) throw new RangeError('Throttle window must be positive seconds');
  if (previous?.lockedUntil && compareInstants(now, previous.lockedUntil) < 0) {
    return { allowed: false, next: previous, retryAt: previous.lockedUntil };
  }
  const windowEnd = previous ? addSeconds(previous.windowStartedAt, policy.windowSeconds) : null;
  const fresh = previous === null || windowEnd === null || compareInstants(now, windowEnd) >= 0;
  const windowStartedAt = fresh ? now : previous.windowStartedAt;
  const attemptCount = (fresh ? 0 : previous.attemptCount) + 1;
  if (attemptCount > policy.limit) {
    const lockedUntil = addSeconds(windowStartedAt, policy.windowSeconds);
    return { allowed: false, next: { windowStartedAt, attemptCount, lockedUntil }, retryAt: lockedUntil };
  }
  return { allowed: true, next: { windowStartedAt, attemptCount, lockedUntil: null }, retryAt: null };
}

/** `<kind>:<hash>` (iam.auth_throttles.throttle_key check). */
export function throttleKey(kind: 'otp_request' | 'mfa_verify' | 'recovery', subject: 'email' | 'ip' | 'user', value: string): string {
  return `${kind}:${subject}:${value}`;
}
