/**
 * Jurisdiction eligibility (12 §3.7, §4.9; M-13, S-11, E-08). Answers come from `vetting.jurisdiction_eligibility`
 * rows, never from a list in code. A sub-national row overrides its country row (D-15).
 */
export const ELIGIBILITY_VALUES = ['eligible', 'not_yet', 'not_possible'] as const;
export type Eligibility = (typeof ELIGIBILITY_VALUES)[number];
export const REASON_CATEGORIES = ['no_entity', 'no_payout_rail', 'classification_review', 'sanctions'] as const;
export type ReasonCategory = (typeof REASON_CATEGORIES)[number];

export interface EligibilityRow {
  readonly countryCode: string;
  readonly regionCode: string | null;
  readonly versionNo: number;
  readonly eligibility: Eligibility;
  readonly reasonCategory: ReasonCategory | null;
  readonly expectedOn: string | null;
  readonly waitlistAllowed: boolean;
  readonly publicNoteKey: string | null;
}

export interface EligibilityAnswer {
  readonly countryCode: string;
  readonly regionCode: string | null;
  /** False when no row exists for the country: nothing has been published, so the answer is "not yet". */
  readonly listed: boolean;
  readonly eligibility: Eligibility;
  readonly reasonCategory: ReasonCategory | null;
  readonly expectedOn: string | null;
  readonly waitlistAllowed: boolean;
  readonly publicNoteKey: string | null;
  readonly versionNo: number | null;
}

export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;
export const REGION_CODE_PATTERN = /^[A-Z]{2}-[A-Z0-9]{1,3}$/;

/**
 * Resolves one answer: the region's current row when it exists, else the country's. A country with no row is
 * reported `not_yet` with `listed = false` and no reason ([decided in build]: an unpublished country is never
 * reported eligible; the page says the list has no entry for it yet). Waitlists are offered for unlisted
 * countries because nothing rules them out.
 */
export function resolveEligibility(rows: readonly EligibilityRow[], countryCode: string, regionCode: string | null): EligibilityAnswer {
  const region = regionCode === null ? undefined : rows.find((r) => r.countryCode === countryCode && r.regionCode === regionCode);
  const country = rows.find((r) => r.countryCode === countryCode && r.regionCode === null);
  const row = region ?? country;
  if (!row) {
    return { countryCode, regionCode, listed: false, eligibility: 'not_yet', reasonCategory: null, expectedOn: null, waitlistAllowed: true, publicNoteKey: null, versionNo: null };
  }
  return {
    countryCode,
    regionCode: row.regionCode,
    listed: true,
    eligibility: row.eligibility,
    reasonCategory: row.reasonCategory,
    expectedOn: row.expectedOn,
    waitlistAllowed: row.waitlistAllowed && row.reasonCategory !== 'sanctions',
    publicNoteKey: row.publicNoteKey,
    versionNo: row.versionNo,
  };
}

/** `SetJurisdictionEligibility` input rules (12 §5.1): reason unless eligible; sanctions never offer a waitlist. */
export function checkEligibilityInput(input: { eligibility: Eligibility; reasonCategory: ReasonCategory | null; waitlistAllowed: boolean; countryCode: string; regionCode: string | null }): 'reason_required' | 'invalid' | null {
  if (!COUNTRY_CODE_PATTERN.test(input.countryCode)) return 'invalid';
  if (input.regionCode !== null && (!REGION_CODE_PATTERN.test(input.regionCode) || !input.regionCode.startsWith(`${input.countryCode}-`))) return 'invalid';
  if (input.eligibility !== 'eligible' && input.reasonCategory === null) return 'reason_required';
  if (input.eligibility === 'eligible' && input.reasonCategory !== null) return 'invalid';
  if (input.reasonCategory === 'sanctions' && input.waitlistAllowed) return 'invalid';
  return null;
}

/** Groups current rows for M-13 (eligible first, then not yet, then not possible). */
export function groupForListing<T extends { eligibility: Eligibility; countryCode: string; regionCode: string | null }>(rows: readonly T[]): Record<Eligibility, T[]> {
  const out: Record<Eligibility, T[]> = { eligible: [], not_yet: [], not_possible: [] };
  for (const r of [...rows].sort((a, b) => a.countryCode.localeCompare(b.countryCode) || (a.regionCode ?? '').localeCompare(b.regionCode ?? ''))) out[r.eligibility].push(r);
  return out;
}
