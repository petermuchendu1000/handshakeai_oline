/**
 * Status-chip and banner tones for modules 22 and 24 (E-48–E-55, L-17, L-25, A-30–A-32).
 *
 * `StatusChip` and `Banner` take their glyph from the tone — `standing` is a green check, `notice` an amber clock,
 * `review` an info mark, `restricted` an alert, `neutral` "not started" — so the tone *is* the claim. Nothing here
 * returns `standing` unless the thing it labels needs nothing further from anyone. A ticket still awaiting a reply,
 * a statutory clock that is running, and a template version that is not published all read as outstanding.
 *
 * Every mapping is exhaustive with an honest default, so a value the query starts returning tomorrow cannot
 * acquire a tick by falling through an `else`.
 */
import type { StatusTone } from '@pantheons/ui';

export type Tone = StatusTone | 'neutral';

/**
 * Ticket status (24 §3.1). Only a resolved ticket is done. An overdue ticket is `notice`, which is the colour the
 * blueprint names for "Overdue, escalated to [role]" (E-54 states) — late, stated plainly, and never a tick.
 */
export function ticketTone(status: string, isOverdue: boolean): Tone {
  if (isOverdue) return 'notice';
  switch (status) {
    case 'resolved':
      return 'standing';
    case 'waiting_on_requester':
      return 'review';
    default:
      return 'neutral'; // open, reopened: with us, nothing achieved yet
  }
}

/** Privacy request status (24 §3.2). A refusal is an alert; a partial outcome is not a success. */
export function privacyStatusTone(status: string): Tone {
  switch (status) {
    case 'fulfilled':
      return 'standing';
    case 'refused':
      return 'restricted';
    case 'partially_fulfilled':
      return 'review';
    case 'extended':
    case 'identity_pending':
    case 'verifying_identity':
      return 'notice';
    default:
      return 'neutral'; // received, in_progress, withdrawn
  }
}

/**
 * The statutory clock on a privacy request (24 §4.10). A stopped clock is **not** an achievement: the outcome
 * carries that, and an ops reviewer must not read "stopped" as "answered well".
 */
export function privacyClockTone(isClosed: boolean, daysLeft: number): Tone {
  if (isClosed) return 'neutral';
  if (daysLeft < 0) return 'restricted';
  return daysLeft <= 5 ? 'notice' : 'neutral';
}

/** Template version status (22 §3.1). Only a published version is in force. */
export function templateStatusTone(status: string | null): Tone {
  switch (status) {
    case 'published':
      return 'standing';
    case 'in_review':
      return 'review';
    case 'retired':
    case 'superseded':
      return 'neutral';
    default:
      return 'neutral'; // draft, or no version yet
  }
}

/** Template lint result (22 §4.5). Only a clean run is a tick; an unknown result never is. */
export function lintTone(status: string | null): Tone {
  switch (status) {
    case 'pass':
      return 'standing';
    case 'warnings':
      return 'notice';
    case 'errors':
      return 'restricted';
    default:
      return 'neutral';
  }
}

/** Webhook endpoint status (22 §3.4). */
export function endpointTone(status: string): Tone {
  switch (status) {
    case 'active':
      return 'standing';
    case 'pending_verification':
      return 'notice';
    case 'disabled':
      return 'review';
    case 'revoked':
      return 'neutral';
    default:
      return 'neutral';
  }
}

/** Webhook delivery status (22 §3.5): the values the table stores, so a success is matched by its real name. */
export function deliveryTone(status: string): Tone {
  switch (status) {
    case 'succeeded':
      return 'standing';
    case 'failed':
      return 'restricted';
    case 'retrying':
      return 'notice';
    case 'cancelled':
      return 'neutral';
    default:
      return 'neutral'; // pending, delivering
  }
}

/**
 * The support desk's queue banner (A-31). A tick is earned only by an empty queue: work still waiting on us is
 * not an achievement, however well the clocks are running.
 */
export function queueTone(counts: { readonly awaitingStaff: number; readonly overdue: number }): StatusTone {
  if (counts.overdue > 0) return 'restricted';
  if (counts.awaitingStaff > 0) return 'notice';
  return 'standing';
}
