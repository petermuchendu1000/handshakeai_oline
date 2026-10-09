/**
 * Availability (11 §2.2 `profile.availability`; E-04, E-47; C20: a forecast input, never a schedule; PRF-13: the
 * minimum rate is private). Working windows are a 21-bit mask: day 0–6 (Monday first) × morning/afternoon/evening.
 */
export const HOURS_BANDS = ['under_10', '10_20', '20_30', '30_plus'] as const;
export type HoursBand = (typeof HOURS_BANDS)[number];

export const ENGAGEMENT_TYPES = ['ongoing', 'short', 'single_qualification', 'referee_review'] as const;
export type EngagementType = (typeof ENGAGEMENT_TYPES)[number];

export const WINDOW_PARTS = ['morning', 'afternoon', 'evening'] as const;
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type WindowPart = (typeof WINDOW_PARTS)[number];

export const PAUSE_REASONS = ['busy', 'leave', 'other'] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];

export function windowBit(day: number, part: number): number {
  if (day < 0 || day > 6 || part < 0 || part > 2) throw new RangeError('window out of range');
  return 1 << (day * 3 + part);
}

export function maskFromWindows(windows: readonly { day: number; part: number }[]): number {
  return windows.reduce((m, w) => m | windowBit(w.day, w.part), 0);
}

export function windowsFromMask(mask: number): { day: number; part: number }[] {
  const out: { day: number; part: number }[] = [];
  for (let day = 0; day < 7; day += 1) for (let part = 0; part < 3; part += 1) if ((mask & windowBit(day, part)) !== 0) out.push({ day, part });
  return out;
}

export function isLooking(pausedUntil: string | null, now: string): boolean {
  return pausedUntil === null || pausedUntil <= now;
}

/** A pause must end in the future and within `profile.max_pause_days` (11 §5.1 PauseLookingForWork). */
export function checkPause(until: string, now: string, maxPauseDays: number): 'ok' | 'past' | 'too_long' {
  const u = Date.parse(until);
  const n = Date.parse(now);
  if (!(u > n)) return 'past';
  if (u - n > maxPauseDays * 86_400_000) return 'too_long';
  return 'ok';
}
