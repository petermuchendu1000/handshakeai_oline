/**
 * The step-up rule (10 §5.2 `RequireRecentMfa`, 35 R-081), pure: no clock, no I/O.
 *
 * `iam.step_up_max_age_seconds` (600) is the platform's longest step-up window. A module may ask for a
 * shorter one; a longer request is clamped to the parameter, so nothing can widen the platform rule. An
 * unknown step-up moment is never recent (fail closed).
 */

/** Where a caller sends someone whose step-up is not recent enough (S-04 challenge, `next` preserved). */
export const STEP_UP_PATH = '/auth/mfa';

export function stepUpWindowSeconds(configuredSeconds: number, requestedSeconds: number | null): number {
  const configured = Number.isFinite(configuredSeconds) && configuredSeconds > 0 ? Math.floor(configuredSeconds) : 1;
  if (requestedSeconds === null || !Number.isFinite(requestedSeconds) || requestedSeconds <= 0) return configured;
  return Math.min(configured, Math.floor(requestedSeconds));
}

export function isStepUpRecent(verifiedAt: string | null, now: string, maxAgeSeconds: number): boolean {
  if (verifiedAt === null) return false;
  const verified = Date.parse(verifiedAt);
  const current = Date.parse(now);
  if (Number.isNaN(verified) || Number.isNaN(current)) return false;
  // A step-up stamped in the future is not trusted either (clock skew must not unlock a sensitive action).
  if (verified > current) return false;
  return current - verified <= maxAgeSeconds * 1000;
}
