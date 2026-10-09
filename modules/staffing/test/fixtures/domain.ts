/**
 * Builders for the pure staffing domain (synthetic values only; ids are fixed UUID-shaped canaries).
 */
import type { EngagementSnapshot, MatchInput, Policy, RunContext, SpecSnapshot } from '../../src/domain/matching';
import { GATE_CODES, TIER_CODES } from '../../src/domain/matching';
import type { OfferTerms } from '../../src/domain/offers';

export const LAB = '0192f2b0-0000-7000-8000-00000000a001';
export const OTHER_LAB = '0192f2b0-0000-7000-8000-00000000a002';
export const PANEL = '0192f2b0-0000-7000-8000-00000000b001';
export const FIELD = '0192f2b0-0000-7000-8000-00000000c001';
export const SUB_FIELD = '0192f2b0-0000-7000-8000-00000000c002';
export const STANDARD = '0192f2b0-0000-7000-8000-00000000d001';
export const QUALIFICATION = '0192f2b0-0000-7000-8000-00000000e001';

export const pid = (n: number) => `0192f2b0-0000-7000-8000-${String(n).padStart(12, '0')}`;

export function engagement(over: Partial<EngagementSnapshot> = {}): EngagementSnapshot {
  return {
    engagementId: '0192f2b0-0000-7000-8000-00000000f001',
    labOrgId: LAB,
    projectId: '0192f2b0-0000-7000-8000-00000000f002',
    fieldId: FIELD,
    panelIds: [PANEL],
    listingMusts: [{ kind: 'field', fieldId: FIELD }],
    acceptedQualifications: [],
    expectedWeeklySeconds: 10 * 3600,
    startOn: '2026-11-02',
    eligibleCountries: ['GB', 'US'],
    protectedCategory: null,
    rate: { amountMinor: '6000', currency: 'GBP', unit: 'hour' },
    hourlyEquivalentMinor: null,
    sector: 'Sample sector',
    taskFamily: null,
    excludeConcurrentTaskFamily: false,
    standardVersionId: STANDARD,
    requiresIdentityVerification: true,
    requiresCalibration: false,
    securityTier: 'standard',
    ...over,
  };
}

export function spec(over: Partial<SpecSnapshot> = {}): SpecSnapshot {
  return { panelSpecId: null, placesNeeded: 2, rows: [], compositionTargets: [], ...over };
}

export function candidate(n: number, over: Partial<MatchInput> = {}): MatchInput {
  return {
    practitionerId: pid(n),
    admittedPanelIds: [PANEL],
    fields: [{ fieldId: FIELD, subFieldIds: [SUB_FIELD], years: 8, currentPractice: true, practiceSetting: 'hospital' }],
    verifiedCredentials: [],
    languages: [{ language: 'en', proficiency: 'native' }],
    level: 'practitioner',
    qualificationBands: [],
    countryCode: 'GB',
    workAuthorisationCountries: ['GB'],
    availableWeeklySeconds: 20 * 3600,
    committedWeeklySeconds: 0,
    availableFromOn: null,
    privateMinimum: null,
    offerRestricted: false,
    restrictionReviewRef: null,
    lookingForWorkPausedUntil: null,
    protectedCategories: [],
    protectedSteppedAwayUntil: null,
    declaredConflicts: [],
    liveTaskFamilies: [],
    trainedStandardIds: [],
    calibratedStandardIds: [],
    identityVerified: false,
    mfaEnrolled: false,
    openOfferCount: 0,
    hasOfferOrPlacementOnEngagement: false,
    lastOfferedAt: null,
    firstAdmittedAt: '2026-09-01T00:00:00Z',
    practiceSetting: 'hospital',
    ...over,
  };
}

/** Parameters in the shape the seeded policy uses; unseeded keys take test values (the app fails closed on them). */
export function policy(over: Partial<Policy['parameters']> = {}): Policy {
  return {
    versionId: '0192f2b0-0000-7000-8000-00000000aa01',
    gates: GATE_CODES,
    tiers: TIER_CODES,
    parameters: {
      idlePriorityDays: 14,
      maxOpenOffersPerPractitioner: 3,
      overcommitFactorBps: 10_000,
      idleFloorShareBps: 2_500,
      minFreeCapacityFractionBps: 5_000,
      fxToleranceBps: 200,
      startDateSlackDays: 7,
      ...over,
    },
  };
}

export function context(over: Partial<RunContext> = {}): RunContext {
  return { runId: '0192f2b0-0000-7000-8000-00000000ab01', now: '2026-10-09T12:00:00Z', countryEligible: { GB: true, US: true }, fxPpm: {}, ...over };
}

export function terms(over: Partial<OfferTerms> = {}): OfferTerms {
  return {
    engagement: { id: '0192f2b0-0000-7000-8000-00000000f001', title: 'Sample engagement', sectorLabel: 'Sample sector', clientName: null },
    rate: { amountMinor: '6000', currency: 'GBP', unit: 'hour', rateCardId: '0192f2b0-0000-7000-8000-00000000ac01', rateMethodVersionId: '0192f2b0-0000-7000-8000-00000000ac02', rateLock: true },
    hours: { expectedWeeklySeconds: 36_000, maxWeeklySeconds: 72_000 },
    dates: { startOn: '2026-11-02', plannedEndOn: null, timeZone: 'Europe/London' },
    ending: { noticeDays: 14, windDownExampleMinor: '84000', windDownRuleVersion: 'wd-1' },
    work: { briefTypes: ['evaluation'], standardVersionId: STANDARD, refereeReviewRateBps: 1000 },
    monitoring: { policy: 'output_only_work_log', proctoringDisclosureRef: null },
    pay: { payoutSchedule: 'weekly', paidActivities: ['briefs'], overrunCapBps: 2000 },
    documents: [{ kind: 'engagement_terms', versionRef: 'terms-v1', sha256: 'a'.repeat(64), summaryVersionRef: 'summary-v1', pages: 4 }],
    protected: null,
    contacts: { engagementLeadStaffId: '0192f2b0-0000-7000-8000-00000000ad01', supportRoute: 'help' },
    ...over,
  };
}
