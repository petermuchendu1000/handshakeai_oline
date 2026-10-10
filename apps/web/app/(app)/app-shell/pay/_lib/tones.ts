/**
 * Status-chip tones for module 17's practitioner pages. `StatusChip` picks its glyph from the tone (standing = check,
 * notice = clock, review = info, restricted = alert, neutral = not started), so the tone IS the affordance: anything
 * still outstanding must never read as done. Nothing here returns `standing` unless the item needs nothing further.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/** Statement pill (17 §3 intro): only a settled payment is `standing`; a return is an error the practitioner sees. */
export function statementTone(status: string): Tone {
  switch (status) {
    case 'paid':
    case 'late_credited':
      return 'standing';
    case 'processing':
      return 'notice';
    case 'returned':
      return 'restricted';
    default:
      return 'neutral'; // scheduled: not yet, so not a tick
  }
}

/** Statement line status at publication (17 §2.2.6). */
export function lineTone(status: string): Tone {
  switch (status) {
    case 'paid':
    case 'released':
      return 'standing';
    case 'held':
    case 'carried_forward':
      return 'notice';
    default:
      return 'neutral'; // pending
  }
}

/** Pay query status (17 §3.4). `needs_input` is the practitioner's to act on, so it is an attention state. */
export function payQueryTone(status: string): Tone {
  switch (status) {
    case 'resolved':
      return 'standing';
    case 'needs_input':
      return 'restricted';
    case 'in_second_review':
    case 'escalated':
      return 'review';
    case 'withdrawn':
      return 'neutral';
    default:
      return 'notice'; // received, with_finance
  }
}

/** Pay method status (17 §3.8): only a ready method can receive money. */
export function methodTone(status: string): Tone {
  switch (status) {
    case 'ready':
      return 'standing';
    case 'needs_attention':
    case 'disabled':
      return 'restricted';
    case 'removed':
      return 'neutral';
    default:
      return 'notice'; // pending_setup, verifying
  }
}

/** Tax profile status (17 §3.9). */
export function taxTone(status: string): Tone {
  switch (status) {
    case 'valid':
      return 'standing';
    case 'invalid':
    case 'expired':
      return 'restricted';
    case 'superseded':
      return 'neutral';
    default:
      return 'notice'; // submitted, validating, expiring
  }
}

/** Late pay incident (17 §3.12): an open incident is still owed, a classified one is explained. */
export function lateIncidentTone(status: string): Tone {
  switch (status) {
    case 'credited':
      return 'standing';
    case 'not_compensable':
      return 'review';
    default:
      return 'notice'; // open
  }
}

/** Next pay (E-29): waiting on setup is an outstanding blocker, never a tick. */
export function nextPayTone(status: string): Tone {
  switch (status) {
    case 'scheduled':
      return 'standing';
    default:
      return 'notice'; // processing, waiting_for_method
  }
}

/** Hold status (17 §3.3): held pay is set aside pending a review; only a resolved hold is settled. */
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
