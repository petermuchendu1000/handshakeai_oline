/**
 * Status-chip tones for the A-26 Open Ledger metrics console. `StatusChip` picks its glyph from the tone
 * (standing = check, notice = clock, review = info, restricted = alert, neutral = not started), so the tone IS
 * the affordance. Nothing here returns `standing` unless the item needs nothing further from anyone.
 *
 * Precedent and shape: `app/(app)/app-shell/pay/_lib/tones.ts` and `app/(ops)/ops-shell/pay/_lib/tones.ts`.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Metric definition status (`draft`, `live_internal`, `published`, `retired`; 20 §2.2). Only a published metric
 * is on the Open Ledger with nothing left to do. `retired` is a deliberate end of life, not a fault, so it does
 * not raise the alert glyph.
 */
export function metricStatusTone(status: string): Tone {
  switch (status) {
    case 'published':
      return 'standing';
    case 'live_internal':
      return 'review';
    default:
      return 'neutral'; // draft, retired
  }
}

/** Data-quality check result (`pass`, `warn`, `fail`; 20 §2.2). */
export function dataQualityTone(result: string): Tone {
  switch (result) {
    case 'pass':
      return 'standing';
    case 'warn':
      return 'notice';
    default:
      return 'restricted'; // fail
  }
}

/**
 * Quarter-freeze status (`open`, `computing`, `in_review`, `frozen`). A frozen quarter is published and settled;
 * every other state is a quarter the Open Ledger has not committed to yet, so none of them can read as done.
 */
export function freezeTone(status: string): Tone {
  switch (status) {
    case 'frozen':
      return 'standing';
    case 'in_review':
      return 'review';
    case 'computing':
      return 'notice';
    default:
      return 'neutral'; // open
  }
}
