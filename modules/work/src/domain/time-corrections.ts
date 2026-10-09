/**
 * Time corrections (15 §3.7, §4.9; E-31, W-06). A practitioner corrects the time on one submission with a reason.
 * Downward corrections and small upward ones are accepted at once; larger upward ones go to the delivery lead,
 * whose decision is a Decision Record (`TIME-CORR/*`). Staff never lower anyone's time (C5).
 */
import { addSeconds, compareInstants, type Instant } from '@pantheons/kernel';

export const REASON_MIN_CHARS = 10;
export const REASON_MAX_CHARS = 280;

export type CorrectionOutcome = 'auto_accepted' | 'pending';

/**
 * `delta <= logged × threshold_bps / 10000`, or a negative delta (the practitioner's own statement), is
 * auto-accepted; anything above needs a human decision (`work.time_correction_review_threshold_bps`, 5000 = +50%).
 */
export function classifyCorrection(loggedSeconds: number, requestedSeconds: number, thresholdBps: number): CorrectionOutcome {
  const delta = requestedSeconds - loggedSeconds;
  if (delta <= 0) return 'auto_accepted';
  return delta * 10_000 <= loggedSeconds * thresholdBps ? 'auto_accepted' : 'pending';
}

/** The correction window closes at the pay-cycle cutoff 17 reported; before 17 accrues the line it is open. */
export function correctionWindowOpen(cycleCutoffAt: Instant | null, now: Instant): boolean {
  return cycleCutoffAt === null || compareInstants(now, cycleCutoffAt) <= 0;
}

/** Hours and minutes typed on E-31/W-06 (no seconds; contrast handshake/24). */
export function requestedFromParts(hours: number, minutes: number): number {
  return Math.max(0, Math.floor(hours)) * 3600 + Math.max(0, Math.floor(minutes)) * 60;
}

/**
 * Adds business days (Monday to Friday) to an instant, for `review_due_at`
 * (`work.time_correction_review_business_days`). [decided in build] Weekdays in UTC: 15 names no calendar for this
 * clock and 26's holiday calendars are tenant-agnostic; a holiday only makes the due date earlier than a
 * calendar-aware one would, which is the practitioner-favourable side.
 */
export function addBusinessDays(from: Instant, days: number): Instant {
  let at = from;
  let left = Math.max(0, Math.floor(days));
  while (left > 0) {
    at = addSeconds(at, 86_400);
    const dow = new Date(at).getUTCDay();
    if (dow !== 0 && dow !== 6) left -= 1;
  }
  return at;
}

/** Adds business hours (Mon–Fri, all 24 h of a weekday, UTC) for `SLA-PROBLEM-ACK` (`work.problem_report_ack_business_hours`). */
export function addBusinessHours(from: Instant, hours: number): Instant {
  let at = from;
  let left = Math.max(0, Math.floor(hours));
  while (left > 0) {
    at = addSeconds(at, 3600);
    const dow = new Date(at).getUTCDay();
    if (dow !== 0 && dow !== 6) left -= 1;
  }
  return at;
}
