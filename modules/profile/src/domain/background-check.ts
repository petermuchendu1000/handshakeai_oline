/** Background checks (11 §3.6; E-10, v1; C1, C4, D-20). */
export const BGC_STATUSES = ['required', 'consented', 'submitted', 'in_progress', 'clear', 'needs_review', 'declined', 'expired'] as const;
export type BgcStatus = (typeof BGC_STATUSES)[number];

export type BgcEvent = 'consent' | 'decline' | 'submitted' | 'in_progress' | 'result_clear' | 'result_review' | 'review_clear' | 'expire';

export function nextBgcStatus(from: BgcStatus, event: BgcEvent): BgcStatus | null {
  switch (event) {
    case 'consent':
      return from === 'required' ? 'consented' : null;
    case 'decline':
      return from === 'required' ? 'declined' : null;
    case 'submitted':
      return from === 'consented' ? 'submitted' : null;
    case 'in_progress':
      return from === 'submitted' || from === 'consented' ? 'in_progress' : null;
    case 'result_clear':
      return from === 'in_progress' ? 'clear' : null;
    case 'result_review':
      return from === 'in_progress' ? 'needs_review' : null;
    case 'review_clear':
      return from === 'needs_review' ? 'clear' : null;
    case 'expire':
      return from === 'clear' ? 'expired' : null;
  }
}

/** The consent sections E-10 shows; consent needs the copy hash, not a forced scroll (E-10 item 5). */
export const CONSENT_SECTIONS = ['disclosure', 'local_notices', 'authorisation'] as const;

/** D-20: a clear check is reusable for another engagement only when its scope is `practitioner` and it is still valid. */
export function reusableClear(rows: readonly { status: BgcStatus; reuseScope: 'engagement' | 'practitioner'; validUntil: string | null; engagementId: string }[], engagementId: string, today: string): boolean {
  return rows.some((r) => r.status === 'clear' && (r.engagementId === engagementId || r.reuseScope === 'practitioner') && (r.validUntil === null || r.validUntil >= today));
}
