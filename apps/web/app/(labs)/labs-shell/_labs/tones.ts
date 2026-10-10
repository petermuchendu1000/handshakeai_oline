/**
 * Status-chip tones for module 13's pages. `StatusChip` picks its glyph from the tone (standing = check,
 * notice = clock, review = info, restricted = alert, neutral = not started), so the tone IS the affordance.
 * On the lab portal that cuts both ways: a tick beside an unsigned statement of work, an unapproved Standard or
 * an unpaid invoice misinforms the reader about a commercial obligation, and an alert beside a deliberate
 * reversal (a withdrawn release, a voided invoice) invents a problem. Nothing here returns `standing` unless the
 * thing it labels needs nothing further from anybody.
 */
import type { StatusTone } from '@pantheons/ui';

type Tone = StatusTone | 'neutral';

/**
 * Domain status → tone, for every status the labs queries return (13 §2.2: scopes, statements of work, Standard
 * versions, releases, workflow versions, engagements, listings, notices, invoices, lab orgs and leads).
 */
export function labsStatusTone(status: string): Tone {
  switch (status) {
    // Settled: nothing is outstanding on this object.
    case 'signed':
    case 'accepted':
    case 'live':
    case 'effective':
    case 'paid':
    case 'active':
    case 'open':
    case 'complete':
    case 'converted':
      return 'standing';
    // Waiting on someone, with a date: the clock is the point.
    case 'sent':
    case 'issued':
    case 'published':
    case 'scheduled':
    case 'changes_requested':
    case 'returned':
      return 'notice';
    // A real problem the reader has to act on.
    case 'overdue':
    case 'suspended':
      return 'restricted';
    // Informational: in motion, superseded, reversed or closed on purpose.
    case 'draft':
    case 'in_review':
    case 'submitted':
    case 'superseded':
    case 'withdrawn':
    case 'void':
    case 'closed':
    case 'ended':
    case 'retired':
    case 'archived':
    case 'disqualified':
    case 'duplicate':
    case 'qualified':
    case 'contacted':
      return 'review';
    // Not started yet.
    case 'new':
    case 'onboarding':
    case 'unpublished':
      return 'neutral';
    default:
      return 'review';
  }
}
