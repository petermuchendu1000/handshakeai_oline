/**
 * Offers (14 §3.9, §4.6, §4.7): the OfferTerms v1 schema, the SendOffers term checks (C13 sector label, C9
 * monitoring equals the listing, C17 rate not below the card, C2 notice not below the minimum), the C3 "pays less"
 * comparison, the never-worse revision rule (I-8) and the places invariant (I-7). Pure.
 */
import { timeZoneSchema } from '@pantheons/kernel';
import { z } from 'zod';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const minor = z.string().regex(/^(0|[1-9][0-9]{0,17})$/);
export const RATE_UNITS = ['hour', 'brief', 'item', 'review', 'module'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

/** OfferTerms, terms_schema_version 1 (14 §4.7). IDs are database UUIDs inside the snapshot. */
export const offerTermsSchema = z.object({
  engagement: z.object({ id: z.uuid(), title: z.string().min(1), sectorLabel: z.string().min(1), clientName: z.string().nullable() }),
  rate: z.object({
    amountMinor: minor,
    currency: z.string().regex(/^[A-Z]{3}$/),
    unit: z.enum(RATE_UNITS),
    rateCardId: z.uuid(),
    rateMethodVersionId: z.uuid(),
    rateLock: z.literal(true),
  }),
  hours: z.object({ expectedWeeklySeconds: z.number().int().positive(), maxWeeklySeconds: z.number().int().positive() }),
  /**
   * The zone `startOn` and `plannedEndOn` are counted in — and the zone every notice date in the placement is
   * later counted in (`todayIn`, `_endings`). Refused rather than coerced, and for a second reason on top of
   * "someone can still fix it": the terms are a hashed, append-only snapshot (`terms_sha256` over
   * `standing.jcs(terms)`), and `offerTermsSchema` is also what reads one back (`accept-offer`,
   * `revise-offer`, `send-offers`). A coercing rule there would hand the reader a `dates` block that no longer
   * matches its own hash, and `changedFields` in `revise-offer` would report a term change to the practitioner
   * that nobody made. The compose path cannot fail on this: `baseTerms` is fed `EngagementTerms`, whose zone
   * `infra/external` has already resolved or replaced with UTC at the module boundary.
   */
  dates: z.object({ startOn: isoDate, plannedEndOn: isoDate.nullable(), timeZone: timeZoneSchema }),
  ending: z.object({ noticeDays: z.number().int().min(0), windDownExampleMinor: minor, windDownRuleVersion: z.string().min(1) }),
  work: z.object({ briefTypes: z.array(z.string().min(1)).min(1), standardVersionId: z.uuid(), refereeReviewRateBps: z.number().int().min(0).max(10_000) }),
  monitoring: z.object({ policy: z.enum(['output_only_work_log', 'client_proctoring']), proctoringDisclosureRef: z.string().min(1).nullable() }),
  pay: z.object({ payoutSchedule: z.string().min(1), paidActivities: z.array(z.string()), overrunCapBps: z.number().int().min(0) }),
  documents: z
    .array(z.object({ kind: z.enum(['engagement_terms', 'confidentiality', 'client_terms', 'ip_assignment']), versionRef: z.string().min(1), sha256, summaryVersionRef: z.string().min(1), pages: z.number().int().min(1) }))
    .min(1),
  protected: z.object({ category: z.string().min(1) }).nullable(),
  contacts: z.object({ engagementLeadStaffId: z.uuid(), supportRoute: z.string().min(1) }),
});
export type OfferTerms = z.infer<typeof offerTermsSchema>;

/** Term overrides a delivery lead may set in the composer (upward only, checked by `checkTermsForSend`). */
export const termOverridesSchema = z
  .object({ rateAmountMinor: minor.optional(), noticeDays: z.number().int().min(0).optional(), expectedWeeklySeconds: z.number().int().positive().optional() })
  .strict();
export type TermOverrides = z.infer<typeof termOverridesSchema>;

export interface ListingFacts {
  monitoringPolicy: 'output_only_work_log' | 'client_proctoring';
  proctoringDisclosureRef: string | null;
  /**
   * The card-backed rate the offer may not go below (C17). This is the engagement's **own** published rate, which
   * is the card 13 resolved and enforced C17 against when it defined the engagement (13 §4.8, `35` R-100), carried
   * on `labs.GetEngagementTerms` as `rateMinor`/`rateUnit`/`currency`/`rateCardId`.
   *
   * 14 does not re-resolve the card from 17: `pay.GetRateCard` answers by **pay subject**, field, level and
   * location group and deliberately refuses lookup by `rateCardId` (a caller holding an id already has the card,
   * and asking by id would skip the effective-from window and the field/level fallback). 14 holds neither a pay
   * subject nor the engagement's field, so any such call would have to guess which card to compare against — and a
   * comparison against the wrong card is worse than no second check. The guard is unchanged: an override still
   * cannot take an offer below the card, in the same unit and currency.
   */
  rateCard: { rateCardId: string; amountMinor: string; currency: string; unit: RateUnit };
}

export type TermsRefusal = 'sector_label_required' | 'monitoring_not_on_listing' | 'rate_below_rate_card' | 'notice_below_minimum';

/** SendOffers validation (I-9): sector label, the listing's monitoring policy, rate ≥ card, notice ≥ minimum. */
export function checkTermsForSend(terms: OfferTerms, listing: ListingFacts, noticeDaysMin: number): TermsRefusal | null {
  if (terms.engagement.sectorLabel.trim().length === 0) return 'sector_label_required';
  if (terms.monitoring.policy !== listing.monitoringPolicy) return 'monitoring_not_on_listing';
  if (terms.monitoring.policy === 'client_proctoring' && terms.monitoring.proctoringDisclosureRef !== listing.proctoringDisclosureRef) return 'monitoring_not_on_listing';
  if (
    terms.rate.currency !== listing.rateCard.currency ||
    terms.rate.unit !== listing.rateCard.unit ||
    BigInt(terms.rate.amountMinor) < BigInt(listing.rateCard.amountMinor)
  ) {
    return 'rate_below_rate_card';
  }
  if (terms.ending.noticeDays < noticeDaysMin) return 'notice_below_minimum';
  return null;
}

/** Applies composer overrides; a rate override below the card is refused later by `checkTermsForSend` (C17). */
export function applyOverrides(base: OfferTerms, o: TermOverrides): OfferTerms {
  const expected = o.expectedWeeklySeconds ?? base.hours.expectedWeeklySeconds;
  return {
    ...base,
    rate: { ...base.rate, amountMinor: o.rateAmountMinor ?? base.rate.amountMinor },
    hours: { expectedWeeklySeconds: expected, maxWeeklySeconds: Math.max(base.hours.maxWeeklySeconds, expected) },
    ending: { ...base.ending, noticeDays: Math.max(base.ending.noticeDays, o.noticeDays ?? base.ending.noticeDays) },
  };
}

export interface PreviousPlacement {
  placementId: string;
  fieldId: string;
  rateUnit: RateUnit;
  currency: string;
  lockedRateMinor: string;
  /** Live, or ended on this date (placement time zone). */
  endedOn: string | null;
  lockedAt: string;
}

/**
 * C3 "pays less" (§4.6 item 4): the most recent placement in the same field and unit (same currency), live or
 * ended within the lookback, compared with the offered rate.
 */
export function paysLess(
  terms: OfferTerms,
  fieldId: string,
  history: readonly PreviousPlacement[],
  today: string,
  lookbackDays: number,
): { paysLess: boolean; comparedPlacementId: string | null; comparedRateMinor: string | null } {
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - lookbackDays * 86_400_000).toISOString().slice(0, 10);
  const candidates = history
    .filter((h) => h.fieldId === fieldId && h.rateUnit === terms.rate.unit && h.currency === terms.rate.currency && (h.endedOn === null || h.endedOn >= cutoff))
    .sort((a, b) => (a.lockedAt < b.lockedAt ? 1 : -1));
  const latest = candidates[0];
  if (!latest) return { paysLess: false, comparedPlacementId: null, comparedRateMinor: null };
  return {
    paysLess: BigInt(terms.rate.amountMinor) < BigInt(latest.lockedRateMinor),
    comparedPlacementId: latest.placementId,
    comparedRateMinor: latest.lockedRateMinor,
  };
}

/** I-8: a revision never lowers rate, notice days or the wind-down example, never changes currency or unit, never drops a document. */
export function revisionWorsens(prev: OfferTerms, next: OfferTerms): string | null {
  if (next.rate.currency !== prev.rate.currency || next.rate.unit !== prev.rate.unit) return 'rate.unit';
  if (BigInt(next.rate.amountMinor) < BigInt(prev.rate.amountMinor)) return 'rate';
  if (next.ending.noticeDays < prev.ending.noticeDays) return 'ending.noticeDays';
  if (BigInt(next.ending.windDownExampleMinor) < BigInt(prev.ending.windDownExampleMinor)) return 'ending.windDownExampleMinor';
  for (const d of prev.documents) if (!next.documents.some((n) => n.kind === d.kind)) return `documents.${d.kind}`;
  return null;
}

/** Top-level and second-level term paths that differ (the E-17 "what changed" banner). */
export function changedFields(prev: OfferTerms, next: OfferTerms): string[] {
  const out: string[] = [];
  for (const key of Object.keys(next) as (keyof OfferTerms)[]) {
    const a = prev[key] as unknown;
    const b = next[key] as unknown;
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
      for (const sub of Object.keys(b as object)) {
        if (JSON.stringify((a as Record<string, unknown>)[sub]) !== JSON.stringify((b as Record<string, unknown>)[sub])) out.push(`${key}.${sub}`);
      }
    } else {
      out.push(key);
    }
  }
  return out.sort();
}

/** I-7 / F4: open offers + live placements + new offers never exceed the engagement's places. */
export function placesAvailable(places: number, liveOrReserved: number, newOffers: number): boolean {
  return liveOrReserved + newOffers <= places;
}

/** Offer status machine (§3.9) as the domain sees it. */
export const OFFER_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  draft: ['sent', 'withdrawn'],
  sent: ['accepted', 'declined', 'expired', 'withdrawn'],
  accepted: ['expired', 'withdrawn'],
  declined: [],
  expired: [],
  withdrawn: [],
};

export function canTransition(from: string, to: string): boolean {
  return (OFFER_TRANSITIONS[from] ?? []).includes(to);
}

/** Skip reasons a delivery lead may give when offering out of order (§3.8, F7). */
export const SKIP_REASON_CODES = [
  'MATCH-SKIP/practitioner_asked_to_pause',
  'MATCH-SKIP/start_date_conflict_confirmed',
  'MATCH-SKIP/composition_target',
  'MATCH-SKIP/language_variant_needed',
  'MATCH-SKIP/other_with_note',
] as const;
export type SkipReasonCode = (typeof SKIP_REASON_CODES)[number];

/**
 * F7: candidates ranked above the lowest offered rank that are still `proposed` and not offered in this call must
 * each carry a skip reason. Returns the practitioner ids missing one.
 */
export function missingSkipReasons(
  candidates: readonly { matchCandidateId: string; rankPosition: number | null; status: string }[],
  offeredIds: ReadonlySet<string>,
  skipReasons: ReadonlyMap<string, string>,
): string[] {
  const offeredRanks = candidates.filter((c) => offeredIds.has(c.matchCandidateId) && c.rankPosition !== null).map((c) => c.rankPosition as number);
  if (offeredRanks.length === 0) return [];
  const lowest = Math.max(...offeredRanks);
  return candidates
    .filter((c) => c.rankPosition !== null && c.rankPosition < lowest && c.status === 'proposed' && !offeredIds.has(c.matchCandidateId) && !skipReasons.has(c.matchCandidateId))
    .map((c) => c.matchCandidateId);
}

/** Typed-name check (E-18): the typed name equals the legal name, ignoring case, spacing and diacritics. */
export function normaliseName(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
export function namesMatch(typed: string, legal: string): boolean {
  return normaliseName(typed).length > 0 && normaliseName(typed) === normaliseName(legal);
}
