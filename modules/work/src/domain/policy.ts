/**
 * The published Work log policy (15 §4.5 rule 7, C9): event types, causes, process-event types and their on/off
 * state, the pause-capture method (35 R-164, R-166 adopting D-06's default), retention and the "never collected"
 * list. M-11, E-49 and the W-01 meter tooltip render from `work.GetWorkLogPolicy`, so the published policy cannot
 * drift from the schema: `work.c9_event_schema_matches_policy` compares these lists with the check constraints.
 * Descriptions are catalogue keys, never free text here.
 */
import { WORK_LOG_CAUSES, WORK_LOG_EVENT_TYPES, type WorkLogCause, type WorkLogEventType } from './work-log';

export const PROCESS_EVENT_TYPES = [
  'paste',
  'reference_answer_opened',
  'critic_enabled',
  'critic_disabled',
  'critic_note_shown',
  'critic_note_dismissed',
  'code_run',
] as const;
export type ProcessEventType = (typeof PROCESS_EVENT_TYPES)[number];

/** What is never collected, on any brief, by anyone (C9, CLAUDE.md principle 3). */
export const NEVER_COLLECTED = [
  'screenshots',
  'screen_recording',
  'webcam',
  'microphone',
  'keystrokes',
  'mouse_movement',
  'other_tabs_or_apps',
  'clipboard_contents',
  'typed_content_in_the_log',
] as const;

/** How pauses are captured (35 R-164; R-166 adopts D-06's default). */
export const PAUSE_CAPTURE = ['explicit_pause', 'idle_hold', 'tab_visibility'] as const;

export interface WorkLogPolicy {
  readonly eventTypes: readonly WorkLogEventType[];
  readonly causes: readonly WorkLogCause[];
  readonly processEventTypes: readonly { type: ProcessEventType; enabled: boolean }[];
  readonly pauseCapture: readonly (typeof PAUSE_CAPTURE)[number][];
  readonly idleHoldMinutes: number;
  readonly neverCollected: readonly (typeof NEVER_COLLECTED)[number][];
  readonly retention: { readonly workLog: string; readonly processEvents: string };
  readonly addTimeNoteRequired: boolean;
}

/**
 * Builds the policy from the live switches: paste-size logging is behind flag `work.paste_event_logging`, off until
 * D-06; critic events behind `work.code_critic`; the idle hold from `work.idle_hold_minutes`.
 */
export function workLogPolicy(input: { pasteLogging: boolean; critic: boolean; codeRunner: boolean; idleHoldMinutes: number; addTimeNoteRequired: boolean }): WorkLogPolicy {
  const enabled = (t: ProcessEventType): boolean => {
    if (t === 'paste') return input.pasteLogging;
    if (t.startsWith('critic_')) return input.critic;
    if (t === 'code_run') return input.codeRunner;
    return true;
  };
  return {
    eventTypes: WORK_LOG_EVENT_TYPES,
    causes: WORK_LOG_CAUSES,
    processEventTypes: PROCESS_EVENT_TYPES.map((type) => ({ type, enabled: enabled(type) })),
    pauseCapture: PAUSE_CAPTURE,
    idleHoldMinutes: input.idleHoldMinutes,
    neverCollected: NEVER_COLLECTED,
    // 15 §2.2: Work log for the pay-record period (D-08); process evidence SOW retention or 400 days, shorter.
    retention: { workLog: 'pay_record_period', processEvents: 'sow_retention_or_400_days' },
    addTimeNoteRequired: input.addTimeNoteRequired,
  };
}
