/**
 * Screening conversations (v1, 12 §3.6, §4.10; E-13; C15). Pure state machine and format rules.
 */
export const SCREENING_FORMATS = ['live_person', 'ai_assisted', 'written'] as const;
export type ScreeningFormat = (typeof SCREENING_FORMATS)[number];
export const SCREENING_STATUSES = ['booked', 'ready', 'in_progress', 'interrupted', 'completed', 'cancelled', 'flagged'] as const;
export type ScreeningStatus = (typeof SCREENING_STATUSES)[number];
export const FLAG_REASONS = ['inappropriate_question', 'interviewer_error', 'accessibility'] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

const TRANSITIONS: ReadonlySet<string> = new Set([
  'booked>ready',
  'ready>in_progress',
  'in_progress>interrupted',
  'interrupted>in_progress',
  'in_progress>completed',
  'in_progress>flagged',
  'interrupted>flagged',
  'flagged>completed',
  'booked>cancelled',
  'ready>cancelled',
]);

export function canTransitionScreening(from: ScreeningStatus, to: ScreeningStatus): boolean {
  return TRANSITIONS.has(`${from}>${to}`);
}

/** Written is always available; AI-assisted only behind `vetting.ai_screening` (D-76); live person needs a booking. */
export function formatAvailable(format: ScreeningFormat, flags: { aiScreening: boolean; schedulingConfigured: boolean }): boolean {
  if (format === 'written') return true;
  if (format === 'ai_assisted') return flags.aiScreening;
  return flags.schedulingConfigured;
}

/** The state a chosen format starts in: a live person waits for the Cal.com booking webhook. */
export function initialStatus(format: ScreeningFormat): ScreeningStatus | null {
  return format === 'live_person' ? null : 'ready';
}
