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
import * as PayContract from '@pantheons/contracts/pay';
import * as LabsContract from '@pantheons/contracts/labs';
import { ListEligibleStaff } from '@pantheons/contracts/iam';
import { GetLegalDocumentText, GetPublishedEntry } from '@pantheons/contracts/content';
import { CountAcceptedSubmissions } from '@pantheons/contracts/quality';
import { decimalToPpm, PPM } from '../domain/fx';
export { CheckEligibility as VettingCheckEligibility } from '@pantheons/contracts/vetting';
export { GetLevel as RecordGetLevel } from '@pantheons/contracts/record';
export { GetWeeklyHoursByField as WorkGetWeeklyHoursByField, ListCompletedTraining as WorkListCompletedTraining } from '@pantheons/contracts/work';
export { CountVerifiedPool as ProfileCountVerifiedPool, GetProfile as ProfileGetProfile, GetPseudonyms as ProfileGetPseudonyms, GetTaxonomy as ProfileGetTaxonomy } from '@pantheons/contracts/profile';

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

// ------------------------------------------------------------------------------------------------------------------
// 17 Pay — the owner publishes these typed, so staffing imports the owner's descriptor (see the file header).
// ------------------------------------------------------------------------------------------------------------------

/** 17 §5.2: the wind-down formula in all three modes (`35` R-103). `notice` is the only input to a notice (X8). */
export const PayCalculateWindDown = PayContract.CalculateWindDown;
/** 17 §5.2: the published card for a **pay subject**, field, level and location group (`35` R-100). */
export const PayGetRateCard = PayContract.GetRateCard;
/** 17 §5.2: the day's ECB reference pair, or `null` when none is stored. `rate` is a decimal string (00 §7.3). */
export const PayGetReferenceFxRate = PayContract.GetReferenceFxRate;
/** 17 §5.2: outstanding accepted pay, holds and the next pay date, for A-10's wind-down plan (14 §5.2). */
export const PayGetPayOwed = PayContract.GetPayOwed;
/** 17 §5.2: whether a payee can be paid, and what is missing if not (14 §4.8 placement start). */
export const PayGetPayeeReadiness = PayContract.GetPayeeReadiness;

/**
 * The wind-down facts staffing stores on `staffing.ending_notices` and puts on the notice event. These are 17's
 * numbers, renamed once here, at the boundary, to the spellings the table's check constraints already pin
 * (`expected_hours_basis in ('offer_hours','trailing_4w_avg','higher_of')`) — so adopting 17's contract needs no
 * migration. 17 returns the per-notice inputs nested under `inputs` and calls the formula `formulaVersion`.
 */
export interface WindDownResult {
  readonly amountMinor: string;
  readonly currency: string;
  readonly noticeDaysRequired: number;
  readonly noticeDaysGiven: number;
  readonly shortfallDays: number;
  readonly expectedHoursBasis: 'offer_hours' | 'trailing_4w_avg' | 'higher_of';
  readonly expectedWeeklySecondsOffer: number;
  readonly expectedWeeklySecondsTrailing: number | null;
  readonly ruleVersion: string;
  readonly calculationSha256: string;
}

/** 17's `expectedHoursRule` spelling ⇒ the spelling `ck_ending_notices__expected_hours_basis` allows. */
const EXPECTED_HOURS_BASIS = {
  offer_hours: 'offer_hours',
  trailing_4_week_average: 'trailing_4w_avg',
  higher_of: 'higher_of',
} as const satisfies Record<z.output<typeof PayContract.CalculateWindDown.output>['inputs']['expectedHoursRule'], WindDownResult['expectedHoursBasis']>;

/** 17's answer in the shape staffing stores. Flattens `inputs` and maps `formulaVersion` ⇒ `ruleVersion`. */
export function windDownView(v: z.output<typeof PayContract.CalculateWindDown.output>): WindDownResult {
  return {
    amountMinor: v.amountMinor,
    currency: v.currency,
    noticeDaysRequired: v.inputs.noticeDaysRequired,
    noticeDaysGiven: v.inputs.noticeDaysGiven,
    shortfallDays: v.inputs.shortfallDays,
    expectedHoursBasis: EXPECTED_HOURS_BASIS[v.inputs.expectedHoursRule],
    expectedWeeklySecondsOffer: v.inputs.offerSecondsPerWeek,
    expectedWeeklySecondsTrailing: v.inputs.trailingSecondsPerWeek,
    ruleVersion: v.formulaVersion,
    calculationSha256: v.calculationSha256,
  };
}

/**
 * `GetReferenceFxRate` in the unit G8 compares in. `null` means "no usable rate" — the pair is not stored, or 17 is
 * unavailable — and the caller must treat that as below the private minimum, never as parity. Same currency is
 * `PPM` (1:1) without a call, because 17 answers `null` for that pair by design.
 */
export async function fxPpm(ctx: { readonly query: QueryCaller; readonly tx: DbTransaction }, base: string, quote: string): Promise<number | null> {
  if (base === quote) return PPM;
  const r = await callExternal(ctx, PayGetReferenceFxRate, { base, quote });
  if (!r.ok || r.value === null) return null;
  return decimalToPpm(r.value.rate);
}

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
export const StandingGetOfferRestriction = queryDescriptor({
  name: 'standing.GetOfferRestriction',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ offerRestricted: z.boolean(), accountReviewRef: z.string().nullable() }),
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

/** 25's GetProtectedSettings answers the signed-in practitioner only; matching needs another person's opt-in (requested). */
export const OpsGetProtectedOptIn = queryDescriptor({
  name: 'ops.GetProtectedOptIn',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ categories: z.array(z.string()), steppedAwayUntil: z.string().nullable() }),
});

export const VettingListQualificationResults = queryDescriptor({
  name: 'vetting.ListQualificationResults',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ items: z.array(z.object({ qualificationId: uuid, bandCode: z.string().nullable(), outcome: z.string(), issuedAt: z.string() })) }),
});

export const ContentGetLegalDocumentText = queryDescriptor({
  name: 'content.GetLegalDocumentText',
  input: z.object({ versionRef: z.string(), summaryVersionRef: z.string().nullable() }),
  output: z.object({ html: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), summaryHtml: z.string().nullable() }),
});
