/**
 * Queries staffing calls in other modules (14 §8), declared here by descriptor because `@pantheons/contracts`
 * carries names only (37 §18). Each descriptor states the shape staffing relies on; the owners' implementations
 * are registered in the composition root under the same name. A call to an unregistered query, or an answer that
 * does not parse against the shape below, fails closed (00 §10, AP11): no offer without terms and a rate card, no
 * notice without a computed wind-down (X8), no match run without engagement terms.
 *
 * Shapes requested from the owners (reported): 13 `GetEngagementTerms`, `ListEngagementListings`,
 * `ListDemandSchedule`, `GetProject`; 17 `CalculateWindDown`, `GetRateCard`, `GetReferenceFxRate`, `GetPayOwed`,
 * `GetPayeeReadiness`; 11 `GetMatchingFacts`, `CountVerifiedPool`, `GetLegalName`; 12 `CheckEligibility`,
 * `GetQualificationResult`, `ListQualificationResults`; 15 `GetWeeklyHoursByField`; 18 `GetOfferRestriction`;
 * 19 `GetLevel`; 25 `GetProtectedSettings`.
 */
import { fail, ok, queryDescriptor, type AnyQueryDescriptor, type DbTransaction, type ErrorCode, type QueryCaller, type Result } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const minor = z.string().regex(/^(0|[1-9][0-9]*)$/);
const rateUnit = z.enum(['hour', 'brief', 'item', 'review', 'module']);

export const criterionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('field'), fieldId: uuid, subFieldId: uuid.optional() }),
  z.object({ kind: z.literal('credential'), credentialTypeId: uuid, jurisdiction: z.string().min(1).max(20) }),
  z.object({ kind: z.literal('years_in_practice'), minYears: z.number().int().min(0).max(60), fieldId: uuid.optional() }),
  z.object({ kind: z.literal('current_practice') }),
  z.object({ kind: z.literal('language'), language: z.string().min(2).max(35), proficiencies: z.array(z.string().min(1)).min(1) }),
  z.object({ kind: z.literal('availability'), minWeeklySeconds: z.number().int().min(0) }),
  z.object({ kind: z.literal('region'), countryCodes: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1) }),
  z.object({ kind: z.literal('qualification_band'), qualificationId: uuid, bands: z.array(z.string().min(1)).min(1) }),
  z.object({ kind: z.literal('level'), minLevel: z.enum(['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead']) }),
]);

export const engagementTermsSchema = z.object({
  engagementId: uuid,
  labOrgId: uuid,
  projectId: uuid,
  title: z.string().min(1),
  status: z.string().min(1),
  fieldId: uuid,
  subFieldIds: z.array(uuid),
  acceptsParentField: z.boolean(),
  places: z.number().int().min(0),
  sectorLabel: z.string(),
  clientName: z.string().nullable(),
  rate: z.object({ amountMinor: minor, currency: z.string().regex(/^[A-Z]{3}$/), unit: rateUnit, rateCardId: uuid, rateMethodVersionId: uuid }),
  hourlyEquivalentMinor: minor.nullable(),
  expectedWeeklySeconds: z.number().int().positive(),
  maxWeeklySeconds: z.number().int().positive(),
  startOn: isoDate,
  plannedEndOn: isoDate.nullable(),
  timeZone: z.string().min(1),
  noticeDays: z.number().int().min(0),
  eligibleCountries: z.array(z.string().regex(/^[A-Z]{2}$/)),
  protectedCategory: z.string().nullable(),
  monitoringPolicy: z.enum(['output_only_work_log', 'client_proctoring']),
  proctoringDisclosureRef: z.string().nullable(),
  mustRequirements: z.array(criterionSchema),
  acceptedQualifications: z.array(z.object({ qualificationId: uuid, bands: z.array(z.string()), paidEstimate: z.string().nullable() })),
  briefTypes: z.array(z.string()).min(1),
  standardVersionId: uuid,
  refereeReviewRateBps: z.number().int(),
  payoutSchedule: z.string(),
  paidActivities: z.array(z.string()),
  overrunCapBps: z.number().int(),
  documents: z.array(z.object({ kind: z.enum(['engagement_terms', 'confidentiality', 'client_terms', 'ip_assignment']), versionRef: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), summaryVersionRef: z.string(), pages: z.number().int() })).min(1),
  securityTier: z.enum(['standard', 'restricted']),
  requiresIdentityVerification: z.boolean(),
  requiresCalibration: z.boolean(),
  requiresClientChecks: z.boolean(),
  taskFamily: z.string().nullable(),
  excludeConcurrentTaskFamily: z.boolean(),
  engagementLeadStaffId: uuid,
  supportRoute: z.string(),
  windDownRuleVersion: z.string(),
});
export type EngagementTerms = z.infer<typeof engagementTermsSchema>;

export const LabsGetEngagementTerms = queryDescriptor({ name: 'labs.GetEngagementTerms', input: z.object({ engagementId: uuid }), output: engagementTermsSchema });
export const LabsListEngagementListings = queryDescriptor({
  name: 'labs.ListEngagementListings',
  input: z.object({ fieldIds: z.array(uuid).optional() }),
  output: z.object({
    items: z.array(z.object({ engagementId: uuid, slug: z.string(), title: z.string(), fieldId: uuid, sectorLabel: z.string(), rate: z.object({ amountMinor: minor, currency: z.string(), unit: rateUnit }), postedAt: z.string() })),
  }),
});
export const LabsListDemandSchedule = queryDescriptor({
  name: 'labs.ListDemandSchedule',
  input: z.object({ fieldIds: z.array(uuid), fromWeekOn: isoDate, weeks: z.number().int().min(1).max(26) }),
  output: z.object({ rows: z.array(z.object({ fieldId: uuid, weekOn: isoDate, signedSowSeconds: z.number().int().min(0), pipelineWeightedSeconds: z.number().int().min(0) })) }),
});
export const LabsGetProject = queryDescriptor({
  name: 'labs.GetProject',
  input: z.object({ projectId: uuid }),
  output: z.object({ projectId: uuid, labOrgId: uuid, name: z.string(), phase: z.string(), engagementIds: z.array(uuid) }),
});

export const windDownResultSchema = z.object({
  amountMinor: minor,
  currency: z.string().regex(/^[A-Z]{3}$/),
  noticeDaysRequired: z.number().int().min(0),
  noticeDaysGiven: z.number().int().min(0),
  shortfallDays: z.number().int().min(0),
  expectedHoursBasis: z.enum(['offer_hours', 'trailing_4w_avg', 'higher_of']),
  expectedWeeklySecondsOffer: z.number().int().positive(),
  expectedWeeklySecondsTrailing: z.number().int().min(0).nullable(),
  ruleVersion: z.string().min(1),
  calculationSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type WindDownResult = z.infer<typeof windDownResultSchema>;
export const PayCalculateWindDown = queryDescriptor({
  name: 'pay.CalculateWindDown',
  input: z.object({
    mode: z.enum(['notice', 'example']),
    placementId: uuid.optional(),
    example: z.object({ rateAmountMinor: minor, currency: z.string(), rateUnit, rateCardId: uuid, rateMethodVersionId: uuid, expectedWeeklySeconds: z.number().int(), noticeDays: z.number().int() }).optional(),
    issuedOn: isoDate,
    endOn: isoDate,
    lostWeeklySeconds: z.number().int().positive().optional(),
  }),
  output: windDownResultSchema,
});
export const PayGetRateCard = queryDescriptor({
  name: 'pay.GetRateCard',
  input: z.object({ rateCardId: uuid, at: z.string() }),
  output: z.object({ rateCardId: uuid, amountMinor: minor, currency: z.string(), unit: rateUnit, rateMethodVersionId: uuid }),
});
export const PayGetReferenceFxRate = queryDescriptor({
  name: 'pay.GetReferenceFxRate',
  input: z.object({ from: z.string(), to: z.string() }),
  output: z.object({ ratePpm: z.number().int().positive(), fetchedAt: z.string() }),
});
export const PayGetPayOwed = queryDescriptor({
  name: 'pay.GetPayOwed',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ outstandingMinor: minor, holdsMinor: minor, currency: z.string(), finalPayOn: isoDate.nullable() }),
});
export const PayGetPayeeReadiness = queryDescriptor({
  name: 'pay.GetPayeeReadiness',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ ready: z.boolean(), readyOn: isoDate.nullable(), firstCutoffAt: z.string().nullable() }),
});

export const matchingFactsSchema = z.object({
  practitionerId: uuid,
  status: z.enum(['active', 'closed']),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable(),
  timeZone: z.string().nullable(),
  fields: z.array(z.object({ fieldId: uuid, subFieldIds: z.array(uuid), years: z.number().int().nullable(), currentPractice: z.boolean(), practiceSetting: z.string().nullable() })),
  verifiedCredentials: z.array(z.object({ credentialTypeId: uuid, jurisdiction: z.string(), verifiedOn: isoDate.nullable(), method: z.string(), expiresOn: isoDate.nullable() })),
  languages: z.array(z.object({ language: z.string(), proficiency: z.string() })),
  workAuthorisationCountries: z.array(z.string().regex(/^[A-Z]{2}$/)),
  availableWeeklySeconds: z.number().int().min(0).nullable(),
  availableFromOn: isoDate.nullable(),
  privateMinimum: z.object({ amountMinor: minor, currency: z.string().regex(/^[A-Z]{3}$/), unit: z.literal('hour') }).nullable(),
  lookingForWorkPausedUntil: isoDate.nullable(),
  declaredConflicts: z.array(z.object({ kind: z.enum(['lab_org', 'sector']), ref: z.string() })),
  identityVerifiedOn: isoDate.nullable(),
});
export type MatchingFacts = z.infer<typeof matchingFactsSchema>;
export const ProfileGetMatchingFacts = queryDescriptor({ name: 'profile.GetMatchingFacts', input: z.object({ practitionerId: uuid }), output: matchingFactsSchema });
export const ProfileCountVerifiedPool = queryDescriptor({
  name: 'profile.CountVerifiedPool',
  input: z.object({ fieldId: uuid, criteria: z.array(criterionSchema) }),
  output: z.object({ count: z.number().int().min(0) }),
});
export const ProfileGetLegalName = queryDescriptor({ name: 'profile.GetLegalName', input: z.object({ practitionerId: uuid }), output: z.object({ legalName: z.string().min(1) }) });

export const VettingCheckEligibility = queryDescriptor({
  name: 'vetting.CheckEligibility',
  input: z.object({ countryCode: z.string().regex(/^[A-Z]{2}$/) }),
  output: z.object({ eligibility: z.string() }),
});
export const VettingGetQualificationResult = queryDescriptor({
  name: 'vetting.GetQualificationResult',
  input: z.object({ qualificationResultId: uuid }),
  output: z.object({ practitionerId: uuid, qualificationId: uuid, fieldId: uuid.nullable(), panelId: uuid.nullable(), outcome: z.string(), bandCode: z.string().nullable() }),
});
export const VettingListQualificationResults = queryDescriptor({
  name: 'vetting.ListQualificationResults',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ items: z.array(z.object({ qualificationId: uuid, bandCode: z.string().nullable(), outcome: z.string(), issuedAt: z.string() })) }),
});
export const WorkGetWeeklyHoursByField = queryDescriptor({
  name: 'work.GetWeeklyHoursByField',
  input: z.object({ fieldId: uuid, weeks: z.number().int().min(1).max(26) }),
  output: z.object({
    medianWorkedWeeklySeconds: z.number().int().min(0).nullable(),
    members: z.array(z.object({ practitionerId: uuid, actualOverDeclaredBps: z.number().int().min(0).nullable() })),
    weeks: z.array(z.object({ weekOn: isoDate, workedSeconds: z.number().int().min(0) })),
  }),
});
export const StandingGetOfferRestriction = queryDescriptor({
  name: 'standing.GetOfferRestriction',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ offerRestricted: z.boolean(), accountReviewRef: z.string().nullable() }),
});
export const RecordGetLevel = queryDescriptor({
  name: 'record.GetLevel',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ level: z.enum(['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead']) }),
});
export const OpsGetProtectedSettings = queryDescriptor({
  name: 'ops.GetProtectedSettings',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ categories: z.array(z.string()), steppedAwayUntil: z.string().nullable() }),
});

/**
 * Calls another module's query and re-parses the answer against staffing's own expectation. Any failure becomes
 * `onFailure` (a documented staffing error), so callers fail closed with a code the page can explain.
 */
export async function callExternal<D extends AnyQueryDescriptor>(
  ctx: { readonly query: QueryCaller; readonly tx: DbTransaction },
  descriptor: D,
  input: z.input<D['input']>,
  onFailure: { code: ErrorCode; category: 'dependency' | 'precondition' } = { code: 'STAFFING.DEPENDENCY_UNAVAILABLE', category: 'dependency' },
): Promise<Result<z.output<D['output']>>> {
  const result = await ctx.query(descriptor, ctx.tx, input);
  if (!result.ok) return fail({ ...onFailure, details: { query: descriptor.name, cause: result.error.code } });
  const parsed = descriptor.output.safeParse(result.value);
  if (!parsed.success) return fail({ ...onFailure, details: { query: descriptor.name, cause: 'contract_mismatch' } });
  return ok(parsed.data as z.output<D['output']>);
}

export const ProfileGetTaxonomyField = queryDescriptor({
  name: 'profile.GetTaxonomyField',
  input: z.object({ fieldId: uuid }),
  output: z.object({ fieldId: uuid, parentFieldId: uuid.nullable(), published: z.boolean() }),
});

export const IamListEligibleStaff = queryDescriptor({
  name: 'iam.ListEligibleStaff',
  input: z.object({ permission: z.string(), labOrgId: uuid.optional() }),
  output: z.object({ users: z.array(z.object({ userId: uuid })) }),
});

/** Two-person rule: the named approver holds the permission (10 `ListEligibleStaff`); unavailable ⇒ refused. */
export async function approverHolds(ctx: { readonly query: QueryCaller; readonly tx: DbTransaction }, userId: string, permission: string, labOrgId?: string): Promise<boolean> {
  const eligible = await callExternal(ctx, IamListEligibleStaff, { permission, ...(labOrgId ? { labOrgId } : {}) });
  return eligible.ok && eligible.value.users.some((u) => u.userId === userId);
}

export const ContentGetPublishedEntry = queryDescriptor({
  name: 'content.GetPublishedEntry',
  input: z.object({ key: z.string() }),
  output: z.object({ key: z.string(), published: z.boolean(), versionRef: z.string().nullable() }),
});

export const LabsGetOnboardingEstimates = queryDescriptor({
  name: 'labs.GetOnboardingEstimates',
  input: z.object({ engagementId: uuid }),
  output: z.object({ steps: z.array(z.object({ kind: z.enum(['documents', 'verification', 'client_checks', 'mfa', 'standards_training', 'calibration', 'pay_setup']), minSeconds: z.number().int().positive(), maxSeconds: z.number().int().positive() })) }),
});

export const QualityCountAcceptedSubmissions = queryDescriptor({
  name: 'quality.CountAcceptedSubmissions',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ count: z.number().int().min(0) }),
});
