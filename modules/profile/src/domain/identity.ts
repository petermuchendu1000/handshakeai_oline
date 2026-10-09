/**
 * Identity verification (11 §3.4, §4.5; E-06; C4, C15; 35 R-091, R-092). Pure rules over the vendor-neutral result
 * the `IdentityVerifier` port returns: the state machine, the attempt policy (never a lockout: a person reviews at the
 * limit), name matching and the vendor deletion date.
 */
export const IDV_STATUSES = ['started', 'processing', 'in_review', 'passed', 'failed', 'abandoned', 'referred'] as const;
export type IdvStatus = (typeof IDV_STATUSES)[number];

export const IDV_TERMINAL: readonly IdvStatus[] = ['passed', 'failed', 'abandoned', 'referred'];

export const IDV_FAILURE_CODES = ['blurred', 'glare', 'document_expired', 'document_unsupported', 'liveness_failed', 'face_mismatch', 'name_mismatch', 'vendor_error'] as const;
export type IdvFailureCode = (typeof IDV_FAILURE_CODES)[number];

export const MANUAL_REVIEW_REASONS = ['max_attempts', 'accessibility', 'unsupported_country', 'name_mismatch', 'practitioner_request'] as const;
export type ManualReviewReason = (typeof MANUAL_REVIEW_REASONS)[number];

export const REQUESTED_CHECK_CODES = ['didit_document_only', 'didit_assisted', 'live_video_check'] as const;
export type RequestedCheckCode = (typeof REQUESTED_CHECK_CODES)[number];

export const DOCUMENT_TYPES = ['passport', 'driving_licence', 'national_id', 'residence_permit', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const CHECKS = ['document', 'liveness', 'face_match', 'name', 'age'] as const;
export type IdvCheck = (typeof CHECKS)[number];

/**
 * What the port returns: results only, never an image, a selfie or a URL to one (C15, PRF-3). `fullName` is used in
 * memory to compute `name_match` and, on a pass with no legal name on file, to prefill it (11 §3.4); it is never
 * stored as a vendor field.
 */
export interface NormalisedIdvResult {
  readonly status: 'started' | 'processing' | 'passed' | 'failed' | 'in_review' | 'abandoned';
  readonly vendorEventId: string | null;
  readonly failureCode: IdvFailureCode | null;
  readonly documentCountry: string | null;
  readonly documentType: DocumentType | null;
  readonly checksPassed: readonly IdvCheck[];
  readonly fullName: string | null;
}

/** 11 §3.4 transitions of a provider session driven by the vendor result. */
export function nextIdvStatus(from: IdvStatus, to: NormalisedIdvResult['status']): IdvStatus | null {
  if (IDV_TERMINAL.includes(from) || from === 'in_review') return null;
  if (to === from) return null;
  if (from === 'started' && (to === 'processing' || to === 'abandoned' || to === 'passed' || to === 'failed')) return to;
  if (from === 'processing' && (to === 'passed' || to === 'failed')) return to;
  // A vendor "In Review" stays processing on our side: our own manual review is a separate row (11 §3.4).
  if ((from === 'started' || from === 'processing') && to === 'in_review') return 'processing';
  return null;
}

const tokens = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0);

/**
 * `name_match` against the legal name (or the preferred name when no legal name is on file): exact when the token sets
 * are equal, partial when every token of the shorter name appears in the longer or initials line up ("J. A. Smith"),
 * otherwise none.
 */
export function nameMatch(vendorName: string | null, profileNames: readonly (string | null)[]): 'exact' | 'partial' | 'none' {
  if (!vendorName) return 'none';
  const v = tokens(vendorName);
  let best: 'exact' | 'partial' | 'none' = 'none';
  for (const candidate of profileNames) {
    if (!candidate) continue;
    const p = tokens(candidate);
    if (p.length === 0) continue;
    const vs = [...v].sort().join(' ');
    const ps = [...p].sort().join(' ');
    if (vs === ps) return 'exact';
    const [short, long] = v.length <= p.length ? [v, p] : [p, v];
    const covered = short.every((t) => long.includes(t) || (t.length === 1 && long.some((l) => l.startsWith(t))));
    const lastSame = v.at(-1) === p.at(-1);
    if (covered && lastSame) best = 'partial';
  }
  return best;
}

/** A provider pass counts only when the vendor passed and the name is not a clear mismatch (11 §3.4 guard). */
export function passOutcome(result: NormalisedIdvResult, match: 'exact' | 'partial' | 'none'): 'passed' | 'name_mismatch' {
  return match === 'none' ? 'name_mismatch' : 'passed';
}

export type AttemptDecision = { kind: 'allowed'; attemptNo: number } | { kind: 'exhausted' } | { kind: 'already_verified' } | { kind: 'session_open' };

/**
 * StartIdentityVerification guard (11 §3.4): no open session; no pass unless re-verification is required (legal-name
 * change, D-51); attempts counted since the last pass, abandoned sessions excluded; at the limit the practitioner is
 * routed to a person (PROFILE.IDV_ATTEMPTS_EXHAUSTED), never locked out.
 */
export function decideAttempt(rows: readonly { status: IdvStatus; method: 'provider' | 'manual_review'; createdAt: string }[], maxAttempts: number, reverificationRequired: boolean): AttemptDecision {
  if (rows.some((r) => r.method === 'provider' && (r.status === 'started' || r.status === 'processing'))) return { kind: 'session_open' };
  const lastPass = rows.filter((r) => r.status === 'passed').map((r) => r.createdAt).sort().at(-1);
  if (lastPass !== undefined && !reverificationRequired) return { kind: 'already_verified' };
  const failed = rows.filter((r) => r.method === 'provider' && r.status === 'failed' && (lastPass === undefined || r.createdAt > lastPass)).length;
  if (failed >= maxAttempts) return { kind: 'exhausted' };
  return { kind: 'allowed', attemptNo: failed + 1 };
}

/** At `profile.idv_max_attempts` failures a manual review opens in the same transaction (C4, PRF-4). */
export function failureOpensReview(attemptNo: number, maxAttempts: number): boolean {
  return attemptNo >= maxAttempts;
}

/** `vendor_data_delete_on` = pass date + `C15.idv_vendor_retention_days` (civil date, UTC). */
export function vendorDeleteOn(passedOn: string, retentionDays: number): string {
  const d = new Date(`${passedOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(0, retentionDays));
  return d.toISOString().slice(0, 10);
}
