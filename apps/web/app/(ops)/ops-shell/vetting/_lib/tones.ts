/**
 * Status-chip tones for module 12's ops-console pages (A-02 Applications queue, A-03 Applicant,
 * A-04 Credential desk). `StatusChip` picks its glyph from the tone (standing = check, notice = clock,
 * review = info, restricted = alert, neutral = not started), so the tone IS the affordance: an application
 * waiting on the applicant, a credential that could not be verified and an AI summary that failed to write must
 * never read as settled. Nothing here returns `standing` unless the item needs nothing further from anyone.
 *
 * Precedent and shape: `app/(app)/app-shell/pay/_lib/tones.ts` and `app/(ops)/ops-shell/pay/_lib/tones.ts`.
 * The practitioner-facing twin of `applicationTone` is `APP_STATUS_TONE` in
 * `app/(app)/app-shell/_vetting/parts.tsx`; both keep `decided` off `standing`, because a decision can be a
 * decline and a tick would read as good news (C8).
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Application status (`in_progress`, `under_review`, `information_requested`, `decided`, `withdrawn`).
 * `information_requested` is the applicant's to act on, and `decided` says only that there is an outcome — the
 * outcome chip next to it says which.
 */
export function applicationTone(status: string): Tone {
  switch (status) {
    case 'information_requested':
      return 'notice';
    case 'under_review':
    case 'decided':
      return 'review';
    default:
      return 'neutral'; // in_progress, withdrawn
  }
}

/**
 * Credential verification result (11 §`profile.credential_verifications`: `pending`, `verified`,
 * `verified_with_note`, `needs_attention`, `unverifiable`, `expired`, `forgery_referred`,
 * `registry_unavailable`). A forgery referral and an unverifiable credential are the two results that stop an
 * admission, so they carry the alert glyph.
 */
export function verificationResultTone(result: string): Tone {
  switch (result) {
    case 'verified':
    case 'verified_with_note':
      return 'standing';
    case 'unverifiable':
    case 'forgery_referred':
    case 'expired':
      return 'restricted';
    case 'needs_attention':
    case 'registry_unavailable':
      return 'notice';
    default:
      return 'neutral'; // pending
  }
}

/**
 * AI applicant-summary status (`queued`, `generating`, `ready`, `failed`, `superseded`). A ready summary is AI
 * output a human still has to weigh, so it stays informational and never takes the success glyph (C16: a model
 * never advances a case on its own).
 */
export function aiSummaryTone(status: string): Tone {
  switch (status) {
    case 'failed':
      return 'restricted';
    case 'queued':
    case 'generating':
      return 'notice';
    case 'superseded':
      return 'neutral';
    default:
      return 'review'; // ready
  }
}
