/**
 * Status-chip tones for module 17's ops-console pages. `StatusChip` picks its glyph from the tone (standing = check,
 * notice = clock, review = info, restricted = alert, neutral = not started), so the tone IS the affordance: a run or
 * exception that still needs finance to act must never read as done.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/** Pay run status (17 §3.5): only a sent or settled run is finished; late and partial failure need action. */
export function runTone(status: string): Tone {
  switch (status) {
    case 'sent':
    case 'settled':
      return 'standing';
    case 'late':
    case 'partially_failed':
      return 'restricted';
    case 'draft':
      return 'neutral';
    default:
      return 'notice'; // ready, approved, sending
  }
}

/** Run exception severity (17 §2.2.5): a blocking exception stops approval. */
export function exceptionTone(severity: string, status: string): Tone {
  if (status === 'resolved') return 'standing';
  return severity === 'blocking' ? 'restricted' : 'notice';
}

/** Pay query status (17 §3.4), from the finance queue's side. */
export function payQueryTone(status: string): Tone {
  switch (status) {
    case 'resolved':
      return 'standing';
    case 'needs_input':
      return 'review'; // waiting on the practitioner, not on finance
    case 'in_second_review':
    case 'escalated':
      return 'review';
    case 'withdrawn':
      return 'neutral';
    default:
      return 'notice'; // received, with_finance
  }
}

/** Hold status (17 §3.3): a proposed hold is waiting for its second person. */
export function holdTone(status: string): Tone {
  switch (status) {
    case 'resolved':
      return 'standing';
    case 'proposed':
      return 'review';
    case 'rejected':
      return 'neutral';
    default:
      return 'notice'; // active
  }
}

/** Rate method version status (17 §3.10). */
export function methodVersionTone(status: string): Tone {
  switch (status) {
    case 'published':
      return 'standing';
    case 'in_review':
      return 'review';
    default:
      return 'neutral'; // draft, superseded
  }
}
