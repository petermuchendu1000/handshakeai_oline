/**
 * Status-chip tones for module 14's ops-console project pages (A-08 Staffing, A-10 Wind-down and endings).
 * `StatusChip` picks its glyph from the tone (standing = check, notice = clock, review = info,
 * restricted = alert, neutral = not started), so the tone IS the affordance: a placement that is still running,
 * an offer nobody has answered or a notice the workflow could not issue must never read as done.
 * Nothing here returns `standing` unless the item needs nothing further from anyone.
 *
 * Precedent and shape: `app/(app)/app-shell/pay/_lib/tones.ts` and `app/(ops)/ops-shell/pay/_lib/tones.ts`.
 * The vocabularies are the ones the migration constrains
 * (`supabase/migrations/20261008500000_staffing_create_supply_and_matching.sql`,
 * `…500100_staffing_create_offers_placements_endings.sql`).
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Placement status (`onboarding`, `active`, `ending`, `ended`). A live placement is work in flight, not a
 * finished thing: only an ended placement needs nothing further, and a placement under notice is the one row on
 * A-10 that needs watching (C2 full notice and wind-down pay).
 */
export function placementTone(status: string): Tone {
  switch (status) {
    case 'ended':
      return 'standing';
    case 'ending':
      return 'notice';
    case 'active':
      return 'review';
    default:
      return 'neutral'; // onboarding: not started on the floor yet
  }
}

/** Match-candidate eligibility (`eligible`, `ineligible`): an ineligible candidate has unmet gates to show. */
export function candidateEligibilityTone(eligibility: string): Tone {
  return eligibility === 'eligible' ? 'standing' : 'restricted';
}

/**
 * Offer status (`draft`, `sent`, `accepted`, `declined`, `expired`, `withdrawn`). A sent offer is a clock running
 * against `expires_at`; an expired offer is a place that was never filled.
 */
export function offerTone(status: string): Tone {
  switch (status) {
    case 'accepted':
      return 'standing';
    case 'sent':
      return 'notice';
    case 'expired':
      return 'restricted';
    case 'declined':
      return 'review';
    default:
      return 'neutral'; // draft, withdrawn
  }
}

/**
 * Ending-notice batch status (`draft`, `pending_approval`, `approved`, `issuing`, `issued`, `partially_blocked`,
 * `cancelled`). `partially_blocked` means at least one practitioner has not been told their engagement is ending
 * (14 §4.10), which is the opposite of done.
 */
export function endingBatchTone(status: string): Tone {
  switch (status) {
    case 'issued':
      return 'standing';
    case 'partially_blocked':
      return 'restricted';
    case 'pending_approval':
      return 'review';
    case 'approved':
    case 'issuing':
      return 'notice';
    default:
      return 'neutral'; // draft, cancelled
  }
}

/**
 * Ending-notice status (`pending`, `blocked`, `issued`, `effective`, `withdrawn`). `blocked` carries
 * `blocked_error_code` and means the notice could not be issued — usually a missing wind-down amount (X8), so the
 * practitioner has had neither notice nor the pay that goes with it.
 */
export function endingNoticeTone(status: string): Tone {
  switch (status) {
    case 'effective':
      return 'standing';
    case 'blocked':
      return 'restricted';
    case 'issued':
      return 'review';
    case 'withdrawn':
      return 'neutral';
    default:
      return 'notice'; // pending
  }
}
