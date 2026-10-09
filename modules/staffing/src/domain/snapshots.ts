/**
 * Building the matching snapshots (14 §4.5.1) from the projection and 13's engagement terms. Pure: the inputs are
 * plain records, so the same mapping serves a run, a replay and the live E-16 explanation.
 */
import type { Criterion, EngagementSnapshot, MatchInput, MatchParameters, SpecSnapshot, TaskFamilyFact } from './matching';

export interface TermsFacts {
  engagementId: string; labOrgId: string; projectId: string; fieldId: string; places: number; sectorLabel: string;
  rate: { amountMinor: string; currency: string; unit: EngagementSnapshot['rate']['unit'] };
  hourlyEquivalentMinor: string | null; expectedWeeklySeconds: number; startOn: string; eligibleCountries: string[]; protectedCategory: string | null;
  mustRequirements: Criterion[]; acceptedQualifications: { qualificationId: string; bands: string[]; paidEstimate: string | null }[];
  taskFamily: string | null; excludeConcurrentTaskFamily: boolean; standardVersionId: string | null; requiresIdentityVerification: boolean;
  requiresCalibration: boolean; securityTier: 'standard' | 'restricted';
}

export function engagementSnapshot(t: TermsFacts, panelIds: string[]): EngagementSnapshot {
  return {
    engagementId: t.engagementId, labOrgId: t.labOrgId, projectId: t.projectId, fieldId: t.fieldId, panelIds, listingMusts: t.mustRequirements,
    acceptedQualifications: t.acceptedQualifications, expectedWeeklySeconds: t.expectedWeeklySeconds, startOn: t.startOn, eligibleCountries: t.eligibleCountries,
    protectedCategory: t.protectedCategory, rate: t.rate, hourlyEquivalentMinor: t.hourlyEquivalentMinor, sector: t.sectorLabel, taskFamily: t.taskFamily,
    excludeConcurrentTaskFamily: t.excludeConcurrentTaskFamily, standardVersionId: t.standardVersionId, requiresIdentityVerification: t.requiresIdentityVerification,
    requiresCalibration: t.requiresCalibration, securityTier: t.securityTier,
  };
}

export interface FeatureFacts {
  practitionerId: string; admittedPanelIds: string[]; fields: MatchInput['fields']; verifiedCredentials: MatchInput['verifiedCredentials']; languages: MatchInput['languages'];
  level: MatchInput['level']; qualificationBands: { qualificationId: string; band: string }[]; countryCode: string | null; workAuthorisationCountries: string[];
  availableWeeklySeconds: number | null; committedWeeklySeconds: number; availableFromOn: string | null; privateMinimum: MatchInput['privateMinimum'];
  offerRestricted: boolean; restrictionReviewRef: string | null; lookingForWorkPausedUntil: string | null; protectedCategories: string[];
  protectedSteppedAwayUntil: string | null; declaredConflicts: MatchInput['declaredConflicts']; trainedStandardIds: string[]; calibratedStandardIds: string[];
  identityVerifiedOn: string | null; mfaEnrolled: boolean; lastOfferedAt: string | null; firstAdmittedAt: string | null;
}

/** Only allow-listed facts cross into the evaluator (§4.5.5): this function is the allowlist. */
export function matchInput(f: FeatureFacts, fieldId: string, load: { open: number; onEngagement: boolean } | undefined, liveTaskFamilies: TaskFamilyFact[]): MatchInput {
  return {
    practitionerId: f.practitionerId,
    admittedPanelIds: f.admittedPanelIds,
    fields: f.fields,
    verifiedCredentials: f.verifiedCredentials.map((c) => ({ credentialTypeId: c.credentialTypeId, jurisdiction: c.jurisdiction, verifiedOn: c.verifiedOn, expiresOn: c.expiresOn })),
    languages: f.languages,
    level: f.level,
    qualificationBands: f.qualificationBands.map((b) => ({ qualificationId: b.qualificationId, band: b.band })),
    countryCode: f.countryCode,
    workAuthorisationCountries: f.workAuthorisationCountries,
    availableWeeklySeconds: f.availableWeeklySeconds,
    committedWeeklySeconds: f.committedWeeklySeconds,
    availableFromOn: f.availableFromOn,
    privateMinimum: f.privateMinimum,
    offerRestricted: f.offerRestricted,
    restrictionReviewRef: f.restrictionReviewRef,
    lookingForWorkPausedUntil: f.lookingForWorkPausedUntil,
    protectedCategories: f.protectedCategories,
    protectedSteppedAwayUntil: f.protectedSteppedAwayUntil,
    declaredConflicts: f.declaredConflicts,
    liveTaskFamilies,
    trainedStandardIds: f.trainedStandardIds,
    calibratedStandardIds: f.calibratedStandardIds,
    identityVerified: f.identityVerifiedOn !== null,
    mfaEnrolled: f.mfaEnrolled,
    openOfferCount: load?.open ?? 0,
    hasOfferOrPlacementOnEngagement: load?.onEngagement ?? false,
    lastOfferedAt: f.lastOfferedAt,
    firstAdmittedAt: f.firstAdmittedAt,
    practiceSetting: f.fields.find((x) => x.fieldId === fieldId)?.practiceSetting ?? null,
  };
}

export function specSnapshot(spec: { id: string; placesNeeded: number } | null, rows: { strength: 'must' | 'preferred'; criterion: Criterion }[], targets: { category: string; targetShareBps: number }[], places: number): SpecSnapshot {
  return { panelSpecId: spec?.id ?? null, placesNeeded: spec?.placesNeeded ?? places, rows, compositionTargets: targets };
}

/** Policy parameters: the published snapshot first, the parameter in force for keys the snapshot lacks. */
export const POLICY_PARAMETER_KEYS: Readonly<Record<keyof MatchParameters, string>> = {
  idlePriorityDays: 'idle_priority_days',
  maxOpenOffersPerPractitioner: 'max_open_offers_per_practitioner',
  overcommitFactorBps: 'overcommit_factor_bps',
  idleFloorShareBps: 'idle_floor_share_bps',
  minFreeCapacityFractionBps: 'min_free_capacity_fraction_bps',
  fxToleranceBps: 'fx_tolerance_bps',
  startDateSlackDays: 'start_date_slack_days',
};
