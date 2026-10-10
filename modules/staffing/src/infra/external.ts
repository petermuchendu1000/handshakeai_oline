/**
 * Queries staffing calls in other modules (14 §8).
 *
 * **Where the owner publishes a typed descriptor, staffing imports and re-exports it** rather than restating the
 * shape (37 §18; the pattern 17 uses in its own `infra/upstream.ts`). The registry resolves a query by name and
 * validates the answer against the *owner's* descriptor, so a local copy that has drifted is not a type error — it
 * is a runtime failure on a live surface, which is how `GetRateCard`, `CalculateWindDown` and `GetReferenceFxRate`
 * came to be called with inputs 17 rejects outright. Importing makes the next drift a build break instead.
 *
 * A call to an unregistered query, or an answer that does not parse, fails closed (00 §10, AP11): no notice without
 * a computed wind-down (X8), no match run without engagement terms, no offer without the terms it is composed from.
 * The offer's C17 floor is the engagement's own card-backed rate, not a second resolution of the card — see
 * `ListingFacts.rateCard` in `domain/offers.ts` for why 17 cannot answer that question from what 14 holds.
 *
 * **Still awaiting an owner's descriptor** (requested under `35` R-070; declared below as the shape staffing needs,
 * and only these): 11 `GetMatchingFacts`; 12 `ListQualificationResults`; 13 `GetOnboardingEstimates`;
 * 18 `GetOfferRestriction`; 25 `GetProtectedOptIn` (25 publishes `GetProtectedSettings`, which answers the
 * signed-in practitioner only — matching needs another person's opt-in).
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
export type RateUnit = z.infer<typeof rateUnit>;

/**
 * 13 carries a rate unit as an open string; 14 stores the five it prices against (`ck` on `staffing.placements`).
 * `null` for anything else, so an engagement priced in a unit 14 does not know is left off the board rather than
 * shown under the wrong unit.
 */
export function asRateUnit(value: string): RateUnit | null {
  const parsed = rateUnit.safeParse(value);
  return parsed.success ? parsed.data : null;
}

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

/**
 * The engagement facts the offer composer and a match run need (14 §4.5.1, §4.6). This is **not** what 13 publishes:
 * `labs.GetEngagementTerms` carries the commercial terms (rate flat as `rateMinor`/`rateUnit`/`currency`/
 * `rateCardId`, `hoursPerWeekMin`/`Max`, `placesCount`, `expectedStartOn`, `eligibleCountryCodes`,
 * `protectedCategories`, `briefTypeCodes`, `standard`, `requirements` as an untyped record) and not the staffing
 * facts below. Until 13 adds them (`labOrgId`, `fieldId`, `subFieldIds`, `acceptsParentField`,
 * `rateMethodVersionId`, `hourlyEquivalentMinor`, typed `mustRequirements`, `acceptedQualifications`, `documents`,
 * `securityTier`, `requiresIdentityVerification`, `requiresCalibration`, `requiresClientChecks`, `taskFamily`,
 * `excludeConcurrentTaskFamily`, `engagementLeadStaffId`, `supportRoute`, `windDownRuleVersion`, `payoutSchedule`,
 * `paidActivities`, `overrunCapBps`, `standardVersionId`), no offer can be composed from 13's answer alone: the
 * fields are absent, not renamed. `engagementTermsGap` lists them, and the contract test asserts the list is
 * exactly what is still missing, so it shrinks as 13 publishes and cannot quietly grow.
 */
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

// ------------------------------------------------------------------------------------------------------------------
// 13 Labs — the owner publishes these typed, so staffing imports the owner's descriptor.
// ------------------------------------------------------------------------------------------------------------------

/** 13 §5.2: one engagement's terms (`35` R-070). See `engagementTermsSchema` above for what 13 does not yet carry. */
export const LabsGetEngagementTerms = LabsContract.GetEngagementTerms;

/** 13's terms in staffing's names and units: the commercial half of `engagementTermsSchema`, and only that half. */
function publishedTermsFacts(t: z.output<typeof LabsContract.GetEngagementTerms.output>): Record<string, unknown> {
  return {
    engagementId: t.engagementId,
    projectId: t.projectId,
    title: t.title,
    status: t.status,
    sectorLabel: t.sectorLabel,
    clientName: t.clientName,
    places: t.placesCount,
    // 13 carries the rate flat; `rateMethodVersionId` is not published, so the rate stays incomplete here too.
    rate: { amountMinor: t.rateMinor, currency: t.currency, unit: t.rateUnit, rateCardId: t.rateCardId },
    // 13 states the week in hours; 14 prices and stores seconds.
    expectedWeeklySeconds: t.hoursPerWeekMin * 3600,
    maxWeeklySeconds: t.hoursPerWeekMax * 3600,
    startOn: t.expectedStartOn,
    plannedEndOn: t.expectedEndOn,
    timeZone: t.timeZone,
    noticeDays: t.noticeDays,
    eligibleCountries: t.eligibleCountryCodes,
    // 13 publishes every Protected category; 14's offer labels one (C14).
    protectedCategory: t.protectedCategories[0] ?? null,
    monitoringPolicy: t.monitoringPolicy,
    proctoringDisclosureRef: t.proctoringScope,
    briefTypes: t.briefTypeCodes,
    refereeReviewRateBps: t.reviewSampleRateBps,
  };
}

/**
 * 13's answer as the engagement facts 14 needs, or a dependency failure **naming the fields 13 still owes**.
 *
 * The mapping above is every field 13 publishes, renamed and converted. The rest of `engagementTermsSchema` is not
 * renamed — it is absent — so this cannot succeed until 13 publishes it, and the failure says exactly which keys
 * are missing rather than reporting a generic shape mismatch. Nothing is defaulted: a fabricated `documents` list
 * would put unsigned documents on an offer (C19), a guessed `securityTier` would place someone on restricted work,
 * and an invented `fieldId` would match against the wrong field. The missing list comes from zod's own issues, so
 * it shrinks on its own as 13 fills the contract in and cannot drift from the schema.
 */
export function engagementTermsFrom(t: z.output<typeof LabsContract.GetEngagementTerms.output>): Result<EngagementTerms> {
  const parsed = engagementTermsSchema.safeParse(publishedTermsFacts(t));
  if (parsed.success) return ok(parsed.data);
  const missing = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].sort();
  return fail({ code: 'STAFFING.DEPENDENCY_UNAVAILABLE' as ErrorCode, category: 'dependency', details: { query: 'labs.GetEngagementTerms', cause: 'contract_incomplete', missing: missing.join(',') } });
}
/** 13 §5.2: the open listings board (E-14). Rows are `listings`, with the rate flat on the card. */
export const LabsListEngagementListings = LabsContract.ListEngagementListings;
/** 13 §5.2: signed-SOW and pipeline schedule (`35` R-070), answered per project — not per field and week. */
export const LabsListDemandSchedule = LabsContract.ListDemandSchedule;

/** The per-field, per-week demand a panel forecast needs (14 §4.4). */
export const demandWeekSchema = z.object({ fieldId: uuid, weekOn: isoDate, signedSowSeconds: z.number().int().min(0), pipelineWeightedSeconds: z.number().int().min(0) });
export type DemandWeek = z.infer<typeof demandWeekSchema>;

/**
 * Weekly demand for one field, or `null` when 13's answer does not carry it.
 *
 * 13 answers one row per signed SOW — project, lab org, planned dates, and the SOW version's own
 * `delivery_schedule` jsonb, which the schema constrains only to `array` or `object`. The forecast needs signed and
 * pipeline-weighted seconds per field per week, so each row's schedule is parsed against exactly that shape and
 * anything else is discarded. `null` (no row carries it) means **demand is unavailable**, which the caller treats
 * like 13 being down: the forecast goes stale and says so. It is never read as "no demand", because a zero would
 * show on A-07 as a panel that needs nobody.
 */
export function demandWeeksForField(rows: readonly { readonly schedule: unknown }[], fieldId: string): DemandWeek[] | null {
  const entries = rows.flatMap((r) => (Array.isArray(r.schedule) ? r.schedule : []));
  // No row carried a schedule list at all, so there is nothing to read — which is not the same as a week of no
  // demand. An empty result from a schedule that *was* read would be zero; an unread schedule must stay unknown.
  if (entries.length === 0) return null;
  const parsed = z.array(demandWeekSchema).safeParse(entries);
  if (!parsed.success) return null;
  return parsed.data.filter((d) => d.fieldId === fieldId);
}
/** 13 §5.2: one project. The summary is nested under `project`; `engagements` are chips, not bare ids. */
export const LabsGetProject = LabsContract.GetProject;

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
/** 17 §5.2: the published pay schedule. 14 reads only the next cutoff, to date the `pay_setup` step (E-19). */
export const PayGetPublicPaySheet = PayContract.GetPublicPaySheet;

/**
 * When pay set-up has to be done by. `GetPayeeReadiness` answers *whether* a payee is ready and what is missing, not
 * when the next cutoff is, so the date comes from the published schedule: the first cycle still open. `null` leaves
 * the step undated rather than inventing a deadline a practitioner would be held to.
 */
export async function nextPayCutoffAt(ctx: { readonly query: QueryCaller; readonly tx: DbTransaction }): Promise<string | null> {
  const sheet = await callExternal(ctx, PayGetPublicPaySheet, {});
  if (!sheet.ok) return null;
  return sheet.value.schedule.upcoming.find((c) => c.status === 'open')?.cutoffAt ?? null;
}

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
 * `mode = 'notice'` — the only input to a notice (X8, `35` R-103). 17 reads the placement itself, so staffing passes
 * the placement and the two dates; an hours reduction is expressed as a **reduction in basis points**, which is how
 * 17 takes it (staffing stores the lost seconds, so `hoursReductionBps` converts at the call site).
 */
export async function windDownForNotice(
  ctx: { readonly query: QueryCaller; readonly tx: DbTransaction },
  input: { placementId: string; noticeOn: string; endOn: string; hoursReductionBps: number | null },
): Promise<Result<WindDownResult>> {
  const r = await callExternal(ctx, PayCalculateWindDown, { mode: 'notice', ...input }, { code: 'STAFFING.WIND_DOWN_UNAVAILABLE' as ErrorCode, category: 'dependency' });
  return r.ok ? ok(windDownView(r.value)) : r;
}

/**
 * `mode = 'example'` — the worked example on an offer, labelled "estimate" and never accrued (`35` R-103). The
 * example covers the **whole** notice period, so nothing is given against what is required (`noticeDaysGiven = 0`,
 * shortfall = the full notice), which is the figure the offer shows under "if we end this early".
 */
export async function windDownExample(
  ctx: { readonly query: QueryCaller; readonly tx: DbTransaction },
  input: { noticeDays: number; offerSecondsPerWeek: number; rateMinor: string; rateUnit: z.output<typeof PayContract.rateUnitSchema>; currency: string },
): Promise<Result<WindDownResult>> {
  const r = await callExternal(
    ctx,
    PayCalculateWindDown,
    { mode: 'example', noticeDaysRequired: input.noticeDays, noticeDaysGiven: 0, offerSecondsPerWeek: input.offerSecondsPerWeek, rateMinor: input.rateMinor, rateUnit: input.rateUnit, currency: input.currency },
    { code: 'STAFFING.WIND_DOWN_UNAVAILABLE' as ErrorCode, category: 'dependency' },
  );
  return r.ok ? ok(windDownView(r.value)) : r;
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


/** 10 §5.2: staff holding a permission. 10 carries a `users` array expressly for 14's two-person check. */
export const IamListEligibleStaff = ListEligibleStaff;

/** Two-person rule: the named approver holds the permission (10 `ListEligibleStaff`); unavailable ⇒ refused. */
export async function approverHolds(ctx: { readonly query: QueryCaller; readonly tx: DbTransaction }, userId: string, permission: string, labOrgId?: string): Promise<boolean> {
  const eligible = await callExternal(ctx, IamListEligibleStaff, { permission, ...(labOrgId ? { labOrgId } : {}) });
  return eligible.ok && eligible.value.users.some((u) => u.userId === userId);
}

/** 23 §5.2: whether a key is published, for the matching policy's public summary (C20). */
export const ContentGetPublishedEntry = GetPublishedEntry;

export const LabsGetOnboardingEstimates = queryDescriptor({
  name: 'labs.GetOnboardingEstimates',
  input: z.object({ engagementId: uuid }),
  output: z.object({ steps: z.array(z.object({ kind: z.enum(['documents', 'verification', 'client_checks', 'mfa', 'standards_training', 'calibration', 'pay_setup']), minSeconds: z.number().int().positive(), maxSeconds: z.number().int().positive() })) }),
});

/** 16 §5.2: accepted-submission count for referral eligibility (`35` R-070). */
export const QualityCountAcceptedSubmissions = CountAcceptedSubmissions;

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

/** 23 §5.2: a legal version's text and hash, for the signing pack (C19). */
export const ContentGetLegalDocumentText = GetLegalDocumentText;
