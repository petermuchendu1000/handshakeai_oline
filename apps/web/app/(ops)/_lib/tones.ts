/**
 * Status-chip tones for module 25's ops-console pages (A-22 Trust and safety, A-23 Protected Assignments
 * welfare). `StatusChip` picks its glyph from the tone (standing = check, notice = clock, review = info,
 * restricted = alert, neutral = not started), so the tone IS the affordance: a welfare request that is still
 * open must never read as handled, and a high-severity signal must not carry a quieter glyph than a
 * medium-severity one. Nothing here returns `standing` unless the item needs nothing further from anyone.
 *
 * Precedent and shape: `app/(app)/app-shell/pay/_lib/tones.ts` and `app/(ops)/ops-shell/pay/_lib/tones.ts`.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Welfare request status (`open`, `acknowledged`, `referred`, `closed`; 25 §`ops.welfare_requests`). Derived from
 * the status itself, never from `acknowledged_at`: a `referred` request has been acknowledged and is still live
 * support in progress (C14, C15), so keying the glyph off the acknowledgement put a tick next to the word
 * "referred". Only a closed request needs nothing further from the Welfare lead.
 */
export function welfareRequestTone(status: string): Tone {
  switch (status) {
    case 'closed':
      return 'standing';
    case 'referred':
      return 'review';
    default:
      return 'notice'; // open, acknowledged: inside the SLA clock, still the lead's to carry
  }
}

/**
 * Trust-and-safety signal severity (`low`, `medium`, `high`, `critical`). The glyph has to rise with the
 * severity, so `high` shares the alert glyph with `critical` rather than dropping back to the quieter info one.
 * No severity is a success state; `low` is the absence of urgency, not an achievement.
 */
export function signalSeverityTone(severity: string): Tone {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'restricted';
    case 'medium':
      return 'notice';
    default:
      return 'neutral'; // low
  }
}
