/**
 * Status-chip tones for module 18's ops-console appeal pages (A-24 Appeals queue, A-25 Appeal case).
 * `StatusChip` picks its glyph from the tone (standing = check, notice = clock, review = info,
 * restricted = alert, neutral = not started), so the tone IS the affordance. Nothing here returns `standing`
 * unless the item needs nothing further from anyone.
 *
 * Precedent and shape: `app/(app)/app-shell/pay/_lib/tones.ts` and `app/(ops)/ops-shell/pay/_lib/tones.ts`.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Decision-clock state of an open appeal (`on_track`, `at_risk`, `breached`; `standing.GetAppealsQueue`).
 * Every row in this queue is an appeal nobody has decided yet, so none of the three states can take the success
 * glyph: "On track" means there is still time, not that the person has been heard. The escalation runs
 * info → clock → alert, so the glyph gets louder as the promised decision date gets closer (C4, C22).
 */
export function appealClockTone(clockState: string): Tone {
  switch (clockState) {
    case 'breached':
      return 'restricted';
    case 'at_risk':
      return 'notice';
    default:
      return 'review'; // on_track: still open, still owed a decision
  }
}
