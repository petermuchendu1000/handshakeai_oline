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
import { fail, ok, queryDescriptor, timeZoneOrUtcSchema, type AnyQueryDescriptor, type DbTransaction, type ErrorCode, type QueryCaller, type Result } from '@pantheons/kernel';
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
 * The engagement facts the offer composer and a match run need (14 §4.5.1, §4.6). `publishedTermsFacts` maps every
 * fact 13 publishes into these names and units; the keys it cannot fill are reported by `engagementTermsFrom`.
 *
 * 13 now publishes the staffing facts it owns — `labOrgId`, `fieldId`, `subFieldIds`, `securityTier`,
 * `rateMethodVersionId`, `standardVersionId`, `engagementLeadStaffId`, and `EngagementRequirements` typed rather
 * than an untyped record. Measured against a seeded world (`labs.GetEngagementTerms` for a defined engagement),
 * what is still unfilled is owned elsewhere, and 13 was right not to invent it: see `OWED_BY` below, which names
 * the owner and the surface for each one, and is what the refusal reports. 13 §5.2 and `35` R-070 list what
 * `GetEngagementTerms` must carry, and none of these are on that list, so "13's contract is incomplete" was the
 * wrong diagnosis — the fields are owed by 17, 12, 23, 24 and 14 itself.
 *
 * Two keys that **were** in this list are not owed by anyone and are filled here, because demanding them of 13
 * refused every caller for nothing:
 *
 * - `windDownRuleVersion` is `pay.CalculateWindDown`'s `formulaVersion`, which `composeTerms` already reads from
 *   17 and writes over the value `baseTerms` was handed (`commands/_terms.ts`). Nothing ever read
 *   `EngagementTerms.windDownRuleVersion`, so requiring it of 13 was dead weight on the only gate.
 * - `hourlyEquivalentMinor` is 14's own derivation (`35` R-105). For an hourly card it *is* the rate, which 13
 *   publishes; for a per-unit card it is the locked unit rate × 3600 ÷ the midpoint of the card's estimate range,
 *   which needs 17's range, so it stays `null` — and `belowPrivateMinimum` already counts a `null` as below the
 *   practitioner's minimum (G8 "ambiguity counts as below"), so the per-unit case fails closed rather than
 *   quietly comparing against nothing.
 *
 * Nothing else is defaulted into a gap: a fabricated `documents` list puts unsigned documents on an offer (C19),
 * and a blank `securityTier` read as "not restricted" is how someone ends up on restricted work. The missing list
 * comes from zod's own issues, so it shrinks on its own and cannot drift from this schema.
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
  // 13's zone, read back from 13's storage: inherited here, so UTC rather than a refusal. An answer that does
  // not parse fails closed (no offer composed, no match run), and IANA removes zones, so refusing a zone 13
  // stored while it was still valid would take out every offer on that engagement over how a date reads.
  timeZone: timeZoneOrUtcSchema,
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
});
export type EngagementTerms = z.infer<typeof engagementTermsSchema>;

/**
 * Who owes each fact of `engagementTermsSchema` that has no source yet, and the surface that would fill it.
 *
 * This exists because the refusal used to read `labs.GetEngagementTerms … contract_incomplete`, which sent every
 * reader to module 13 for a field 13 was never asked to publish (13 §5.2, `35` R-070). Each line below was
 * checked against the schema, the migrations and the architecture: a field with no column, no command and no
 * decision is an open question for its owner, not a gap in 13's answer, and it is reported as such so the next
 * reader looks in the right place. A field 13 *does* publish but whose value does not parse is reported
 * separately (`unmapped`), because that one really is 13's answer being wrong.
 */
const OWED_BY: Readonly<Record<string, string>> = {
  acceptedQualifications:
    '12 — `vetting.qualification_engagements` holds the link (LinkQualification), but no query publishes the accepted qualifications and bands of one engagement; `35` R-070 lists `ListQualificationResults` as still owed',
  acceptsParentField:
    '14 — the pool rule of 14 §4.5 (`poolPanels`), with no stored setting anywhere: no table in any schema has the column',
  documents:
    '23 and 14 — `content.GetLegalDocumentText` serves one version’s text and sha256, but three of the four kinds of 14 §4.7 (`engagement_terms`, `confidentiality`, `ip_assignment`) are not `content.LEGAL_DOCUMENT_KEYS`, no surface records `pages` or `summaryVersionRef`, and no command composes the list at compose time',
  excludeConcurrentTaskFamily:
    '13 — gate G13 (14 §4.5.3) reads "if the engagement sets `exclude_concurrent_task_family`"; `labs.engagements` has no such column and 13 §2.2 does not define one',
  overrunCapBps:
    '17 — `pay.rate_method_versions` holds `overrun_cap_kind` and `overrun_cap_multiple_bps` (17 §2.2), reachable from the `rateMethodVersionId` 13 publishes, but no query answers by method version; and one bps field cannot carry the `fixed_per_subject` kind at all, so `OfferTerms.pay.overrunCapBps` needs its own shape before it can be filled',
  paidActivities:
    '17 — the `paySubject` of every `pay.rate_cards` row of the engagement’s rate method version is the list (C1), and 13 publishes `rateMethodVersionId`, but `GetRateCard` answers by pay subject and has no by-method-version form',
  payoutSchedule:
    '17 — the schedule is decided and parameterised (`pay.cycle_cadence`, `pay.cycle_cutoff_weekday`, `pay.pay_day_offset_business_days`; Q-PAY-02 settled bi-weekly per `35` R-166), but no query publishes it, and 14 may not read another module’s parameters (`00` §12.3)',
  requiresCalibration:
    '14 and 19 — `record.level_criteria_versions.requires_calibration` is per level, not per engagement; the placement onboarding step of 14 §4.8 has no stored setting',
  requiresClientChecks:
    '14 — 14 §4.7 starts "client-required checks if any" on acceptance; nothing records whether this engagement has any',
  requiresIdentityVerification: '14 — the verification onboarding step of 14 §4.8, with no stored setting on the engagement or the panel',
  supportRoute:
    '24 — `support.contact_routes` exists as release-synced reference data (24 §3.6, `35` R-143), but no query publishes which route an engagement’s practitioners use',
  taskFamily:
    '13 — the other half of G13; `quality.ceiling_references.task_family` is 16’s measurement concept, not an engagement term, and `labs.engagements` has no column',
};

// ------------------------------------------------------------------------------------------------------------------
// 13 Labs — the owner publishes these typed, so staffing imports the owner's descriptor.
// ------------------------------------------------------------------------------------------------------------------

/** 13 §5.2: one engagement's terms (`35` R-070). See `engagementTermsSchema` above for what 13 does not yet carry. */
export const LabsGetEngagementTerms = LabsContract.GetEngagementTerms;

/**
 * 13's monitoring vocabulary ⇒ 14's. **14 maps, decided here.** Both sides pin their own spelling in a check
 * constraint — `ck_engagements__monitoring_policy` allows `output_only`/`proctored_disclosed` (13 §2.2), and
 * `ck_offer_revisions__monitoring` allows `output_only_work_log`/`client_proctoring` on the offer's terms jsonb —
 * so whichever side changed its words would need a migration and a backfill of live rows, while a boundary rename
 * needs neither. 14 maps because 14 is the consumer, and because this file already does exactly this for 17's
 * `expectedHoursRule`. An unrecognised value maps to `null` and fails the parse: C9 says the offer must state the
 * monitoring the listing stated, so an unknown policy is a refusal, never a default to the gentler one.
 */
const MONITORING_POLICY: Readonly<Record<string, 'output_only_work_log' | 'client_proctoring'>> = {
  output_only: 'output_only_work_log',
  proctored_disclosed: 'client_proctoring',
};

/**
 * 13's typed `EngagementRequirements` v1 as 14's must-criteria, or `null` when it states a bar 14 cannot gate on.
 *
 * `fieldIds`, `minYearsInPractice` and `currentPracticeRequired` map exactly. `credentials` and `languages` do not:
 * 13 stores the lab's own words and a bare language code, with no credential-type id from 11's taxonomy and no
 * proficiency, and says so in its own contract — that needs `EngagementRequirements` v2. 14 therefore **refuses**
 * rather than map the three it understands: G2 only checks the criteria in this list, so dropping a stated must
 * would silently match people who do not meet it, which is worse than no match run at all (C20).
 */
function mustCriteriaFrom(r: z.output<typeof LabsContract.GetEngagementTerms.output>['requirements']): z.input<typeof criterionSchema>[] | null {
  if (r.credentials.length > 0 || r.languages.length > 0) return null;
  const out: z.input<typeof criterionSchema>[] = r.fieldIds.map((fieldId) => ({ kind: 'field' as const, fieldId }));
  if (r.minYearsInPractice !== null) out.push({ kind: 'years_in_practice', minYears: r.minYearsInPractice });
  if (r.currentPracticeRequired) out.push({ kind: 'current_practice' });
  return out;
}

/** 13's terms in staffing's names and units. Absent keys stay absent: `engagementTermsFrom` names them. */
function publishedTermsFacts(t: z.output<typeof LabsContract.GetEngagementTerms.output>): Record<string, unknown> {
  return {
    engagementId: t.engagementId,
    labOrgId: t.labOrgId,
    projectId: t.projectId,
    title: t.title,
    status: t.status,
    sectorLabel: t.sectorLabel,
    clientName: t.clientName,
    /**
     * The field the engagement was priced and paneled on — 13's `fieldId`, which is `requirements.fieldIds[0]`,
     * the id `DefineEngagement` resolved the rate card with (13 §4.8 item 1). Not the Standard's field: panelling
     * on a different one would staff work these terms were not priced for.
     */
    fieldId: t.fieldId,
    subFieldIds: t.subFieldIds,
    /** Null when the project is unreadable, and left absent here so the offer refuses (see the note on `places`). */
    securityTier: t.securityTier,
    engagementLeadStaffId: t.engagementLeadStaffId,
    standardVersionId: t.standardVersionId,
    mustRequirements: mustCriteriaFrom(t.requirements),
    /**
     * The engagement's cap on places. 14 is a system caller, so 13 serves it the **real** count even when the lab
     * has declined to print the number on its listing (D-70) — the display choice is not a secret from the module
     * enforcing the cap. A `null` therefore means the lab stated no cap at all, which `engagementTermsFrom`
     * refuses on: `placesAvailable` is the I-7 cap, and both defaults are wrong, since "unlimited" over-offers
     * beyond what can be honoured and zero sends nothing.
     */
    places: t.placesCount,
    rate: { amountMinor: t.rateMinor, currency: t.currency, unit: t.rateUnit, rateCardId: t.rateCardId, rateMethodVersionId: t.rateMethodVersionId },
    /**
     * 14's own derivation (`35` R-105), not a fact 13 owes. For an hourly card the hourly equivalent is the rate
     * itself; for a per-unit card it is the locked unit rate × 3600 ÷ the midpoint of the card's estimate range,
     * which needs 17's `estimateMinSeconds`/`estimateMaxSeconds` for this card, so it stays `null` until 17
     * serves them. `belowPrivateMinimum` reads the rate directly when the unit is `hour` and treats a `null` as
     * below the practitioner's minimum (G8), so the per-unit case fails closed rather than comparing nothing.
     */
    hourlyEquivalentMinor: t.rateUnit === 'hour' ? t.rateMinor : null,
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
    monitoringPolicy: MONITORING_POLICY[t.monitoringPolicy] ?? null,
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
  /**
   * The two nulls behind `placesCount` are different failures and must not collapse into one (D-70):
   *
   * - **withheld from the listing** — the number exists, and a system caller is entitled to it, so 14 receiving
   *   `null` here means it was served the listing's answer rather than the system's. That is an entitlement
   *   problem to fix, not an engagement without a cap, and saying "the lab stated no cap" would send whoever
   *   reads the error looking in the wrong place.
   * - **no cap stated** — genuinely unfillable, since no query can invent a cap the lab never set. The generic
   *   path below names `places`, and the offer refuses until the engagement has one.
   */
  if (t.placesCount === null && t.placesCountWithheldFromListing) {
    return fail({
      code: 'STAFFING.DEPENDENCY_UNAVAILABLE' as ErrorCode,
      category: 'dependency',
      details: { query: 'labs.GetEngagementTerms', cause: 'places_withheld_from_caller', needs: 'the real places count, which 13 serves to a system caller' },
    });
  }
  // A bar 14 cannot gate on is its own refusal, not a missing field: the fields are all there, the vocabulary is
  // not. Reported separately so the fix is read as "EngagementRequirements v2", not "13 owes another key".
  if (mustCriteriaFrom(t.requirements) === null) {
    return fail({
      code: 'STAFFING.DEPENDENCY_UNAVAILABLE' as ErrorCode,
      category: 'dependency',
      details: { query: 'labs.GetEngagementTerms', cause: 'requirements_not_gateable', needs: 'EngagementRequirements v2: credential type ids and language proficiencies' },
    });
  }
  const parsed = engagementTermsSchema.safeParse(publishedTermsFacts(t));
  if (parsed.success) return ok(parsed.data);
  const missing = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].sort();
  // Two different failures, reported apart (the point of `OWED_BY`): a fact nobody has a source for yet, which
  // is an open question for the module named, and a fact 13 does publish whose value does not parse, which is
  // 13's answer being wrong. Saying `labs.GetEngagementTerms … contract_incomplete` for both sent every reader
  // to 13 for twelve fields that 13 §5.2 and `35` R-070 never put on its surface.
  const unsourced = missing.filter((m) => OWED_BY[m] !== undefined);
  const unmapped = missing.filter((m) => OWED_BY[m] === undefined);
  return fail({
    code: 'STAFFING.DEPENDENCY_UNAVAILABLE' as ErrorCode,
    category: 'dependency',
    details: {
      cause: unmapped.length > 0 ? 'engagement_terms_unreadable' : 'offer_facts_unsourced',
      missing: missing.join(','),
      ...(unsourced.length > 0 ? { owedBy: Object.fromEntries(unsourced.map((m) => [m, OWED_BY[m] as string])) } : {}),
      ...(unmapped.length > 0 ? { query: 'labs.GetEngagementTerms', unmapped: unmapped.join(',') } : {}),
    },
  });
}
/** 13 §5.2: the open listings board (E-14). Rows are `listings`, with the rate flat on the card. */
export const LabsListEngagementListings = LabsContract.ListEngagementListings;
/** 13 §5.2: signed-SOW and pipeline demand per field and ISO week (`35` R-070). */
export const LabsListDemandSchedule = LabsContract.ListDemandSchedule;

/** The per-field, per-week demand a panel forecast needs (14 §4.2 `wfi-1.0`, S(w) and P(w)). */
export type DemandWeek = z.output<typeof LabsContract.ListDemandSchedule.output>['rows'][number]['schedule'][number];

/**
 * Weekly demand for one field: the weeks 13 published, `[]` for a real absence of demand, or `null` when the
 * figures cannot be trusted and no forecast may be computed from them.
 *
 * The distinction is the whole point of this function, and there are three wrong answers, not two:
 *
 * - **No weeks ⇒ `[]`, not `null`.** An empty answer means no project has an engagement on this field in the
 *   window. That is a real absence, which 14 is specified to treat as "no forecast" (X9) — the honest outcome,
 *   and not an outage to be papered over by leaving a stale forecast in place.
 * - **Unweighable pipeline hours ⇒ `null`.** With `pipelineWeighting = 'weights_not_decided'` every
 *   `pipelineWeightedSeconds` of an UNSIGNED row is 0 for want of D-38's probability weights, not because there is
 *   no pipeline; the unweighted hours are in `pipelineSeconds`. Reading that zero as P(w) understates demand, and
 *   an understated forecast closes intake against C7 on a number nobody decided. So when this field's only demand
 *   is pipeline, 14 declines to compute: the previous forecast stands and ages out by `C7.forecast_max_age_days`.
 *   **Weight `pipelineSeconds` here when D-38 lands.**
 * - **Signed hours ⇒ never discarded, whatever `pipelineWeighting` says.** This used to return `null` for the
 *   whole answer whenever the weighting was unavailable, and 13 hard-codes `weights_not_decided` until D-38
 *   settles — so S(w) was thrown away on every run of every panel, `forecast_status` could never leave `none`,
 *   and `SetPanelIntake` refused `STAFFING.FORECAST_NOT_CURRENT` for ever: no panel could open intake at all,
 *   which is C7's Work-First Intake refusing to admit anyone *because* there is work. S(w) carries no undecided
 *   weight: 13 states (`modules/labs/src/domain/demand.ts`) that a signed row's `pipelineWeightedSeconds` is 0
 *   "because it is a fact that a signed SOW contributes nothing to the pipeline — not because the pipeline is
 *   unknown", the hours being places × hours-per-week off the signed terms. So the signed rows are kept and the
 *   unweighable pipeline rows are dropped. The result is a forecast on exact signed demand that may *understate*
 *   it; 14 §3.1 and §4.2 already answer that case — `places_set > places_recommended` needs a second approver
 *   with `intake:approve` — whereas "no current forecast" has no override anywhere in the specification.
 *
 * `engagementsWithUnknownPlaces` on a week marks demand whose hours 13 could not count (D-70 withholding), so the
 * seconds are a floor, never the whole number. It is passed through untouched for the forecast to carry.
 */
export function demandWeeksForField(answer: z.output<typeof LabsContract.ListDemandSchedule.output>, fieldId: string): DemandWeek[] | null {
  const onField = (rows: typeof answer.rows): DemandWeek[] => rows.flatMap((r) => r.schedule).filter((d) => d.fieldId === fieldId);
  if (answer.pipelineWeighting === 'available') return onField(answer.rows);
  const signed = onField(answer.rows.filter((r) => r.signed));
  // A week row exists only for an engagement actually running in it (13 §5.2), so an unsigned week on this field
  // is pipeline demand whose weight nobody has decided. With no signed hours to forecast on, that is the one case
  // where the figures cannot be trusted and no forecast may be computed.
  if (signed.length === 0 && onField(answer.rows.filter((r) => !r.signed)).length > 0) return null;
  return signed;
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
  // 11's stored availability zone. `null` means "not stated" and must stay `null` — `refresh-candidate-features`
  // copies it into `candidate_features.time_zone`, where UTC would be a claim nobody made. Non-null is coerced:
  // `time_zone` is a FORBIDDEN_FACTOR, so this can never rank or exclude anyone, and a stale zone must not stop a
  // match run that does not read it.
  timeZone: timeZoneOrUtcSchema.nullable(),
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
