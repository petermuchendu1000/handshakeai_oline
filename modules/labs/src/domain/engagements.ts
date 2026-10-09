/**
 * Engagements and listings (13 §2.2 engagements, engagement_listings, §3.13, §3.14, §4.8, §4.9; C2, C3, C9, C13,
 * C14, C17, D-33, D-70, D-72, D-74): the requirements and description shapes, DefineEngagement term guards,
 * OpenEngagement guards, the "pays less" label, listing badges and status variants. Pure.
 */
import { z } from 'zod';
import type { ClientNameDisclosure, EngagementStatus, MonitoringPolicy, ProjectPhase } from './enums';
import { OPENABLE_PHASES } from './project';

export const REQUIREMENTS_SCHEMA_VERSION = 1;
export const LISTING_CONTENT_SCHEMA_VERSION = 1;

/** `EngagementRequirements` v1 (read by 12 and 14). */
export const engagementRequirementsSchema = z.object({
  fieldIds: z.array(z.uuid()).min(1).max(30),
  credentials: z.array(z.object({ fieldId: z.uuid(), requirement: z.string().trim().min(1).max(300) })).max(60).default([]),
  minYearsInPractice: z.number().int().min(0).max(60).nullable().default(null),
  currentPracticeRequired: z.boolean().default(false),
  languages: z.array(z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/)).max(20).default([]),
});
export type EngagementRequirements = z.infer<typeof engagementRequirementsSchema>;

/** Fixed listing sections (M-05). */
export const LISTING_SECTIONS = ['what_youll_do', 'good_verdict', 'who_for', 'how_reviewed', 'timeline', 'when_it_ends'] as const;
export const listingDescriptionSchema = z.object(
  Object.fromEntries(LISTING_SECTIONS.map((s) => [s, z.string().max(4000).default('')])) as Record<(typeof LISTING_SECTIONS)[number], z.ZodDefault<z.ZodString>>,
);
export type ListingDescription = z.infer<typeof listingDescriptionSchema>;

/** Contract summary: six rows with clause references (C19). */
export const contractSummarySchema = z
  .array(z.object({ label: z.string().trim().min(1).max(120), value: z.string().trim().min(1).max(400), clauseRef: z.string().max(40).nullable().default(null) }))
  .max(6)
  .default([]);

export function descriptionComplete(d: Partial<Record<string, string>>): (typeof LISTING_SECTIONS)[number][] {
  return LISTING_SECTIONS.filter((s) => (d[s] ?? '').trim().length === 0);
}

/** C2 minimum notice for an engagement of this length (13 §4.8 item 1, D-39). */
export function minimumNoticeDays(expectedLengthDays: number, p: { long: number; short: number; longThresholdDays: number }): number {
  return expectedLengthDays > p.longThresholdDays ? p.long : p.short;
}

export interface RateCardFacts {
  readonly rateCardId: string;
  readonly rateMethodVersionId: string;
  readonly amountMinor: bigint;
  readonly unit: string;
  readonly currency: string;
  readonly protectedPremiumBps: number | null;
}

export interface DefineGuardInput {
  readonly rateMinor: bigint;
  readonly rateUnit: string;
  readonly currency: string;
  readonly card: RateCardFacts;
  readonly noticeDays: number;
  readonly minimumNoticeDays: number;
  readonly sectorLabel: string | null;
  readonly clientNameShown: boolean;
  readonly orgDisclosure: ClientNameDisclosure;
  readonly orgHasPermissionFile: boolean;
  readonly monitoringPolicy: MonitoringPolicy;
  readonly proctoringScope: string | null;
  readonly proctoredFlagOn: boolean;
  readonly isProtected: boolean;
  readonly protectedCategories: readonly string[];
  readonly protectedPremiumBps: number | null;
  readonly ineligibleCountries: readonly string[];
}

export type DefineProblem =
  | 'RATE_BELOW_PUBLISHED_METHOD'
  | 'NOTICE_DAYS_BELOW_MINIMUM'
  | 'SECTOR_LABEL_REQUIRED'
  | 'CLIENT_NAME_NOT_PERMITTED'
  | 'PROCTORING_NOT_ALLOWED'
  | 'PROTECTED_TERMS_INCOMPLETE'
  | 'COUNTRY_NOT_ELIGIBLE';

/** §4.8 item 1: term guards (C17 rate card, C2 notice, C13 sector and naming, C9 proctoring, C14 Protected, 12 eligibility). */
export function defineProblems(g: DefineGuardInput): DefineProblem[] {
  const out: DefineProblem[] = [];
  if (g.rateUnit !== g.card.unit || g.currency !== g.card.currency || g.rateMinor < g.card.amountMinor) out.push('RATE_BELOW_PUBLISHED_METHOD');
  if (g.noticeDays < g.minimumNoticeDays) out.push('NOTICE_DAYS_BELOW_MINIMUM');
  if (g.sectorLabel === null || g.sectorLabel.length === 0) out.push('SECTOR_LABEL_REQUIRED');
  if (g.clientNameShown && !(g.orgDisclosure === 'permitted' && g.orgHasPermissionFile)) out.push('CLIENT_NAME_NOT_PERMITTED');
  if (g.monitoringPolicy === 'proctored_disclosed' && (!g.proctoredFlagOn || g.proctoringScope === null || g.proctoringScope.trim().length === 0)) out.push('PROCTORING_NOT_ALLOWED');
  if (g.monitoringPolicy === 'output_only' && g.proctoringScope !== null) out.push('PROCTORING_NOT_ALLOWED');
  if (g.isProtected) {
    const premiumOk = g.protectedPremiumBps !== null && g.protectedPremiumBps > 0 && (g.card.protectedPremiumBps === null || g.protectedPremiumBps >= g.card.protectedPremiumBps);
    if (g.protectedCategories.length === 0 || !premiumOk) out.push('PROTECTED_TERMS_INCOMPLETE');
  } else if (g.protectedCategories.length > 0 || g.protectedPremiumBps !== null) {
    out.push('PROTECTED_TERMS_INCOMPLETE');
  }
  if (g.ineligibleCountries.length > 0) out.push('COUNTRY_NOT_ELIGIBLE');
  return out;
}

/** C3 label input for 14's offer composer: the predecessor paid more for the same unit and currency. */
export function paysLessThanPredecessor(rateMinor: bigint, rateUnit: string, currency: string, predecessor: { rateMinor: bigint; rateUnit: string; currency: string } | null): boolean {
  if (predecessor === null) return false;
  return predecessor.rateUnit === rateUnit && predecessor.currency === currency && rateMinor < predecessor.rateMinor;
}

export interface OpenGuardInput {
  readonly status: EngagementStatus;
  readonly projectPhase: ProjectPhase;
  readonly projectPaused: boolean;
  readonly sowSigned: boolean;
  readonly standardLiveOrScheduled: boolean;
  readonly workflowActive: boolean;
  readonly factsMissing: readonly string[];
  readonly descriptionMissing: readonly string[];
}

export type OpenProblem = 'not_openable_status' | 'project_phase' | 'project_paused' | 'sow_not_signed' | 'standard_not_ready' | 'workflow_not_active' | `fact:${string}` | `section:${string}`;

export function openProblems(g: OpenGuardInput): OpenProblem[] {
  const out: OpenProblem[] = [];
  if (g.status !== 'draft' && g.status !== 'closed') out.push('not_openable_status');
  if (!OPENABLE_PHASES.includes(g.projectPhase)) out.push('project_phase');
  if (g.projectPaused) out.push('project_paused');
  if (!g.sowSigned) out.push('sow_not_signed');
  if (!g.standardLiveOrScheduled) out.push('standard_not_ready');
  if (!g.workflowActive) out.push('workflow_not_active');
  for (const f of g.factsMissing) out.push(`fact:${f}`);
  for (const s of g.descriptionMissing) out.push(`section:${s}`);
  return out;
}

/** L9: the facts a live listing must state (M-05: "To be confirmed" cannot publish). */
export function listingFactsMissing(e: {
  rateMinor: bigint | null;
  hoursPerWeekMin: number | null;
  hoursPerWeekMax: number | null;
  expectedLengthDays: number | null;
  noticeDays: number | null;
  eligibleCountryCodes: readonly string[];
  monitoringPolicy: string | null;
  sectorLabel: string | null;
}): string[] {
  const out: string[] = [];
  if (e.rateMinor === null || e.rateMinor <= 0n) out.push('rate');
  if (e.hoursPerWeekMin === null || e.hoursPerWeekMax === null) out.push('hours');
  if (e.expectedLengthDays === null) out.push('length');
  if (e.noticeDays === null) out.push('notice');
  if (e.eligibleCountryCodes.length === 0) out.push('eligibility');
  if (e.monitoringPolicy === null) out.push('monitoring');
  if (e.sectorLabel === null) out.push('sector');
  return out;
}

/** Fields ReviseEngagementListing may change; anything else is a term (LABS.TERMS_CHANGE_NOT_ALLOWED). */
export const REVISABLE_LISTING_FIELDS = ['description', 'places_count', 'closes_on', 'show_places_count', 'is_indexable', 'contract_summary'] as const;

/** Badges computed with the published rule (13 §4.8 item 3). Dates are civil dates in the engagement's zone. */
export function listingBadges(input: { publishedOn: string | null; closesOn: string | null; today: string; newDays: number; closingSoonDays: number }): { isNew: boolean; closingSoon: boolean } {
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  const isNew = input.publishedOn !== null && days(input.publishedOn, input.today) < input.newDays && days(input.publishedOn, input.today) >= 0;
  const closingSoon = input.closesOn !== null && days(input.today, input.closesOn) >= 0 && days(input.today, input.closesOn) <= input.closingSoonDays;
  return { isNew, closingSoon };
}

export type ListingVariant = 'open' | 'limited' | 'closing_soon' | 'closed' | 'paused_by_client';

export function listingVariant(input: { listingStatus: string; showPlacesCount: boolean; closingSoon: boolean; projectPaused: boolean }): ListingVariant {
  if (input.listingStatus === 'closed' || input.listingStatus === 'archived') return 'closed';
  if (input.projectPaused) return 'paused_by_client';
  if (input.closingSoon) return 'closing_soon';
  if (!input.showPlacesCount) return 'limited';
  return 'open';
}

/** `closes_on` reached in the engagement's zone (job `labs.close_due_engagements`). */
export function closesOnReached(closesOn: string | null, todayInZone: string): boolean {
  return closesOn !== null && closesOn < todayInZone;
}
