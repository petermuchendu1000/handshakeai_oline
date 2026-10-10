/**
 * Status-chip and banner tones for module 16's pages. `StatusChip` and `Banner` pick their glyph from the tone
 * (standing = check, notice = clock, review = info, restricted = alert, neutral = not started), so the tone IS
 * the affordance. Nothing here returns `standing` unless the thing it labels needs nothing further and went the
 * subject's way: a decided challenge, a review that is merely "released", or a Referee qualification that is
 * "suspended" must never read as a green tick next to a practitioner's open question.
 *
 * Precedent: `app/(app)/app-shell/pay/_lib/tones.ts`.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Challenge status (16 §3.6, E-28/A-14). A decided challenge is information, not success: the decision may have
 * upheld the original review, so it is never a tick. `assigned` is the state where someone else owes an answer.
 */
export function challengeTone(status: string): Tone {
  switch (status) {
    case 'submitted':
    case 'assigned':
      return 'notice';
    case 'decided':
      return 'review';
    case 'withdrawn':
      return 'neutral';
    case 'expired':
      return 'restricted';
    default:
      return 'neutral'; // draft: nothing has been sent yet
  }
}

/**
 * The outcome of one challenged point (16 §3.6). `revised` and `overturned` mean the challenger's reading was
 * accepted, which is a settled, favourable result; `upheld` leaves the original review standing, so it is
 * information, never a tick.
 */
export function challengePointTone(outcome: string | null): Tone {
  switch (outcome) {
    case 'revised':
    case 'overturned':
      return 'standing';
    case 'upheld':
      return 'review';
    default:
      return 'neutral'; // not decided yet
  }
}

/** Calibration round outcome (16 §3.9, E-22). Only `calibrated` is finished. */
export function calibrationOutcomeTone(outcome: string | null): Tone {
  if (outcome === 'calibrated') return 'standing';
  if (outcome === 'below_threshold') return 'notice';
  return 'neutral';
}

/** Referee qualification status (16 §3.7, A-12/E-45). A suspension is an alert, not a neutral note. */
export function qualificationTone(status: string): Tone {
  switch (status) {
    case 'active':
      return 'standing';
    case 'calibration_required':
      return 'notice';
    case 'suspended':
      return 'restricted';
    case 'lapsed':
    case 'withdrawn':
      return 'neutral';
    default:
      return 'review'; // proposed: under consideration
  }
}

/** Reference (gold) set and item status (16 §3.8, A-13). A disputed item is under review, never a tick. */
export function goldTone(status: string): Tone {
  switch (status) {
    case 'active':
      return 'standing';
    case 'disputed':
      return 'notice';
    case 'retired':
    case 'archived':
      return 'neutral';
    default:
      return 'review'; // candidate
  }
}

/** SLA clock state on a challenge (16 §3.6, A-14). */
export function slaTone(slaStatus: string | null): Tone {
  switch (slaStatus) {
    case 'breached':
      return 'restricted';
    case 'at_risk':
      return 'notice';
    default:
      return 'review';
  }
}

/** Pilot go/no-go decision (16 §3.11, L-10). */
export function pilotDecisionTone(decision: string): Tone {
  switch (decision) {
    case 'go':
      return 'standing';
    case 'stop':
      return 'restricted';
    default:
      return 'notice'; // revise
  }
}

/** Exit-criterion and acceptance-criterion result (16 §3.11, 21 §3.3). */
export function criterionTone(status: string): Tone {
  switch (status) {
    case 'met':
      return 'standing';
    case 'not_met':
      return 'restricted';
    default:
      return 'review'; // not_measurable
  }
}

/** Lab issue status (16 §3.13, L-14). Only a resolved issue is done. */
export function labIssueTone(status: string): Tone {
  switch (status) {
    case 'resolved':
      return 'standing';
    case 'awaiting_lab':
      return 'restricted';
    case 'open':
      return 'notice';
    default:
      return 'review'; // in_progress
  }
}

/** Authenticity signal class (16 §3.14, A-15). Detector output alone can never restrict anyone. */
export function signalClassTone(signalClass: string): Tone {
  return signalClass === 'detector' ? 'notice' : 'review';
}
