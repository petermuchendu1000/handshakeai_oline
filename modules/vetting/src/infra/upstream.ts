/**
 * Queries of other modules as vetting calls them: through the query registry by name, never by importing the
 * module (33 §2.4, R-021).
 *
 * Every descriptor below is the **owner's** published one from `@pantheons/contracts/<owner>`. The registry
 * resolves a call by name and validates the answer against the owner's descriptor (`QueryRegistry.caller` →
 * `executeQuery`), so a local restatement is never checked against anything: it only decides the type this module
 * sees. When the two disagree the call still "succeeds" and `callUpstream` then re-parses the owner's answer
 * against the local shape and reports a healthy owner as unavailable — a run-time refusal that neither `tsc` nor a
 * test with a fake can catch. `pay.GetRateCard` cost this module its whole qualification-publish path once already
 * (a local `unit` key where 17 answers `rateUnit`), so the five descriptors still declared here are the only ones
 * the owner cannot serve as published, and each says why.
 *
 * An owner that has not registered its query, or answers in a shape this module cannot read, is reported as
 * `unavailable`, and each caller applies the failure rule its document states (fail closed, waitlist only,
 * "unavailable since").
 */
import { queryDescriptor, type DbTransaction, type QueryCaller, type AnyQueryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { RenderPractitionerNotice as CommsRenderPractitionerNotice } from '@pantheons/contracts/comms';
import { GetLegalDocument as ContentGetLegalDocument } from '@pantheons/contracts/content';
import { ListDeclaredConflicts as IamListDeclaredConflicts } from '@pantheons/contracts/iam';
import { GetEngagementTerms as LabsGetEngagementTerms, GetPublicEngagementFacts as LabsGetPublicEngagementFacts, GetStandardVersion as LabsGetStandardVersion } from '@pantheons/contracts/labs';
import { GetRateCard as PayGetRateCard } from '@pantheons/contracts/pay';
import { GetIdentitySummary as ProfileGetIdentitySummary, GetProfile as ProfileGetProfile, GetReusableSteps as ProfileGetReusableSteps, GetTaxonomy as ProfileGetTaxonomy } from '@pantheons/contracts/profile';
import { GetPanelCapacity as StaffingGetPanelCapacity, GetPanelFacts as StaffingGetPanelFacts, GetPanelField as StaffingGetPanelField } from '@pantheons/contracts/staffing';
import { GetStandingStatus as StandingGetStandingStatus, ListReasonCodes as StandingListReasonCodes } from '@pantheons/contracts/standing';
import { GetQualificationRun as WorkGetQualificationRun } from '@pantheons/contracts/work';
import { sql } from './rows';

const id = z.string().min(1);

// ---- 10 Identity and access ---------------------------------------------------------------------------------------

/**
 * `ListDeclaredConflicts` (10 §5.2, 35 R-085), as `refreshExclusions` in `commands/support.ts` asks it: with a
 * `practitionerId` subject, so 10 answers who has declared a conflict **about** this applicant, and each row's
 * `userId` is the declarer the case must exclude. 10's published descriptor, the way 18 and 19 take it
 * (`modules/standing/src/queries/upstream.ts`, `modules/record/src/infra/upstream.ts`); the answer carries kinds
 * only, never the note text, which does not leave 10.
 */
export const ListDeclaredConflicts = IamListDeclaredConflicts;

// ---- 11 Practitioner Profile -------------------------------------------------------------------------------------

/**
 * 11's own descriptors. `GetReusableSteps` answers a **bare array** of step facts; the local copy this replaces
 * wrapped them in `{ steps, residenceCountryCode }`, so the re-parse failed on every answer: the checklist kept
 * 11's rows frozen ("profile unavailable"), `ReevaluateJurisdiction` skipped every application, and
 * `proposeEligibilityDraft` always answered `residence_unknown`. The invented `residenceCountryCode` is 11's
 * `GetIdentitySummary.residenceCountry` (a query 11 publishes for 12 — 11 §5.2), which is why that descriptor is
 * imported here too. 11's step statuses are `attention` / `with_a_person`, not the local copy's `needs_attention` /
 * `waiting`, and 11 answers no `waitingDetailKey`; `domain/application.ts` maps them (`reusableStepFact`).
 */
export const GetReusableSteps = ProfileGetReusableSteps;
export const GetIdentitySummary = ProfileGetIdentitySummary;

/**
 * `GetTaxonomy`: the local copy declared `versionNo` as an optional **number**, where 11 answers
 * `number | null` — the first answer with no published version in force would have failed the re-parse and read as
 * "11 unavailable", which in `support.ts` means no field labels anywhere in 12's staff pages.
 */
export const GetTaxonomy = ProfileGetTaxonomy;

/**
 * `GetProfile` (A-03, 12 §8 "11 GetProfile / GetVerificationStatus"). The local copy invented `headline`,
 * `yearsOfPractice` and `currentRole`, which 11 does not answer at all, and declared `fields` and `languages` as
 * arrays of strings where 11 answers arrays of objects — so the re-parse failed and the A-03 applicant case showed
 * no profile at all. 11 masks the answer for staff callers itself (`identity` null, `masked` set), and
 * `queries/staff.ts` forwards an explicit projection rather than the owner's whole answer (X10, PRF-6).
 */
export const GetProfile = ProfileGetProfile;

/**
 * **Deliberately narrower than 11's `GetVerificationStatus`, and not to be replaced by it.** 11's published
 * descriptor carries the identity-verification record (attempt counts, failure codes, handoff state, document
 * country, vendor deletion date, manual-review reasons), the work-authorisation declaration and every background
 * check, none of which 12 reads: the two call sites here want the credential list for the A-03 card and for the
 * AI-assist evidence bundle, and nothing else. `ProfileGetWorkAuthorisation` was reverted for exactly this reason
 * (ADR-0025, principle 4), and this shape is `z.object` rather than passthrough so the rest is dropped at the
 * module boundary instead of travelling into an AI prompt.
 *
 * The field names are 11's (`credentialId`, `typeLabel`, `verifiedAt`): the local copy said `id`, `label` and
 * `verifiedOn`, so every answer failed the re-parse and both call sites read 11 as unavailable — A-03 showed
 * "no credentials" for every applicant and the evidence bundle carried none.
 */
export const GetVerificationStatus = queryDescriptor({
  name: 'profile.GetVerificationStatus',
  input: z.object({ practitionerId: id }),
  output: z.object({
    credentials: z.array(z.object({ credentialId: id, typeLabel: z.string(), status: z.string(), method: z.string().nullable(), verifiedAt: z.string().nullable() })),
  }),
});

// ---- 13 Labs ------------------------------------------------------------------------------------------------------

/**
 * 13's own descriptor. The local copy drifted five ways: `fieldId` was required where 13 answers
 * `uuid | null` (an answer with no field failed the re-parse), `requirementVersionNo` is 13's
 * `requirementsSchemaVersion`, `closedOn` is `closesOn` / `closedAt`, and `panelId`, `backgroundCheckRequired` and
 * `phoneRequired` are not on 13's surface at all — they read `undefined` behind optional types, so a
 * client-required background check was silently dropped from the checklist and an engagement application fell back
 * to the application's own `panel_id` for its panel. Those three are reported to 13 as gaps.
 */
export const GetEngagementTerms = LabsGetEngagementTerms;

/**
 * 13's own descriptor, and the **only** 13 read the anonymous half of E-01 may make.
 *
 * `GetEngagementTerms` is not readable by an anonymous caller and never could be: 13 §5.2 gives it to "engaged
 * practitioners (offer or placement), lab `projects:read`, staff, 14, 12 and 19 (system)", 13 §8 dashes anonymous
 * out of that row, and 13's published output shape requires `labOrgId`, `projectId`, `rateCardId` and
 * `rateMethodVersionId` — four columns the `anon` role is granted no select on at all
 * (`supabase/migrations/20261008410200_labs_create_engagements.sql:437`: "anon reads listing facts only (column
 * grant; never lab_org_id, project or rate-card refs)"). The kernel runs a callee with the **caller's** actor
 * (`QueryRegistry.caller`), so `StartApplicationIntent` — anonymous by 12 §5.1 and §6.1 — was asking for the terms
 * as `anon` and every E-01 apply died on `LABS.UNAUTHENTICATED`. Admitting anonymous to the terms would only have
 * moved the refusal to `permission denied for table engagements`, so 13 published this narrower query instead
 * (13 §5.2, E-01 and M-05): the apply gate from `labs.public_engagement_facts`, which M-04 and M-05 already
 * publish to anyone. It carries no fact a listing card does not.
 *
 * It answers neither `fieldId` nor a panel, and does not need to: the intent stores no field, and
 * `vetting.application_intents.panel_id` is null for an engagement target by `ck_application_intents__target`, so
 * the panel is 14's to resolve later under `StartApplication`'s practitioner or system actor.
 */
export const GetPublicEngagementFacts = LabsGetPublicEngagementFacts;

/**
 * 13's own descriptor. Only the version's `status` is read (the publish guard), and 13's answer carries every
 * clause body and comment, so `publish-qualification-version.ts` asks for `headerOnly: true`.
 */
export const GetStandardVersion = LabsGetStandardVersion;

// ---- 14 Staffing ------------------------------------------------------------------------------------------------

/**
 * 14's own descriptors. `GetPanelCapacity` matched 14's contract field for field (the one descriptor in this sweep
 * that had not drifted). `GetPanelField` replaces part of the local `staffing.GetPanelOutlook`: 14's published
 * `GetPanelOutlook` takes no input and answers the **calling practitioner's** memberships plus the listed panels
 * (`authorize: isPractitioner`), so 12's system, staff and anonymous calls for one panel by id could only ever
 * answer FORBIDDEN or fail the re-parse — panel-target applications could not be started at all. The panel's field
 * comes from `GetPanelField` and its intake state from `GetPanelCapacity`; the panel's display name and published
 * expected date are not reachable by a non-practitioner caller and are reported to 14 as a gap.
 */
export const GetPanelCapacity = StaffingGetPanelCapacity;
export const GetPanelField = StaffingGetPanelField;

/**
 * 14's own descriptor. `GetPanelFacts` answers a panel by id **or by the field it serves**, and 14 published that
 * second input for this module: "`fieldId` as an alternative input is what an engagement-target application needs:
 * the panel an admitted applicant joins is the field panel for the engagement's field, and a panel is 14's entity —
 * 13 holds no panel column and no event gives it one, so an engagement's terms cannot answer it (R-021)."
 * `commands/checklist.ts` `resolveTarget` calls it, because 12 §3.1 requires every application to carry a panel and
 * `vetting.applications.panel_id` is `not null`.
 *
 * **Owner gap, reported to 14.** `modules/staffing/src/queries/get-panel-facts.ts:22` gates it
 * `either(isSystemActor, staff(…))`, and E-01 runs `StartApplication` and `GetApplyCard` as the **applicant**, so a
 * practitioner caller is refused and the whole engagement apply path still fails closed here. The facts are the
 * ones `staffing.public_panels_v` publishes to anyone (14's own note on the query), so admitting a practitioner
 * discloses nothing new; 13 settled the same question the same way for the same journey
 * (`modules/labs/src/queries/engagements.ts:32` gates `GetEngagementTerms`
 * `isLabOrStaff(a) || isPractitioner(a) || isSystemActor(a)`). 14 owes `isPractitioner` here, and on
 * `GetPanelField` (`isSystemActor` only) and `GetPanelCapacity` for the panel-target branch.
 */
export const GetPanelFacts = StaffingGetPanelFacts;

// ---- 16 Quality -------------------------------------------------------------------------------------------------

/**
 * **Owner gap, now recorded in 16's own document as §11 Q-20; not replaceable by 16's published
 * `GetReviewOutcomesForAttempt`.** 16 publishes that
 * name with `{ submissionIds }` as its input and a per-submission summary (`decision`, `band`, `outcomeType`,
 * `issues`) as its answer. 12 holds no submission ids at this point, and needs what 12 §4.3 item 3 says it needs:
 * the **criterion bands** of the review, by brief, with the Referee who gave them, to copy into
 * `qualification_brief_grades`. Until 16 answers that, every call here fails input validation inside 16 and
 * `RecordQualificationGrade` refuses with `dependency` — the shape below is the documented one (12 §5.2, 16 §5.2),
 * kept so the call site is honest about what it needs.
 */
export const GetReviewOutcomesForAttempt = queryDescriptor({
  name: 'quality.GetReviewOutcomesForAttempt',
  input: z.object({ attemptId: id }),
  output: z.object({
    reviews: z.array(
      z.object({
        briefId: id,
        submissionId: id.nullable().optional(),
        reviewId: id,
        refereeId: id.nullable().optional(),
        criterionBands: z.record(z.string(), z.string()),
        criterionNotes: z.record(z.string(), z.string()).optional(),
      }),
    ),
  }),
});

/**
 * **Owner gap, now recorded in 16's own document as §11 Q-21.** 16 publishes
 * `quality.GetRefereeEligibilityForField` with `{ fieldId }` as its
 * input and `{ activeReferees }` as its answer — a count for the A-05 planner, not an answer about a person. 12
 * needs "is this practitioner an active Referee in this field (or its parent)" to admit a grader
 * (`AssignQualificationGrader`, `IssueQualificationResult`), which 16 answers today only inside the staff-facing
 * `GetRefereeRoster` (load caps, flags, challenge statistics) — far more than 12 may read. Both call sites fail
 * closed while the gap is open.
 */
export const GetRefereeEligibilityForField = queryDescriptor({
  name: 'quality.GetRefereeEligibilityForField',
  input: z.object({ practitionerId: id, fieldId: id }),
  output: z.object({ eligible: z.boolean(), levelLabel: z.string().nullable().optional() }),
});

// ---- 15 Work ----------------------------------------------------------------------------------------------------

/**
 * 15's own descriptor. The local copy added `loggedSeconds` and a per-brief `submittedAt`, neither of which 15
 * answers (they read `undefined` behind optional types), and missed `allDone`, which is exactly the fact
 * `SubmitQualificationAttempt` computes by hand.
 */
export const GetQualificationRun = WorkGetQualificationRun;

// ---- 17 Pay -----------------------------------------------------------------------------------------------------

/**
 * 17 §5.2 `GetRateCard(pay_subject, field_id, level, pay_location_group, at)` (35 R-100) — **17's own descriptor**.
 *
 * The local copy this replaced required a `unit` key. 17 answers `rateUnit`, so every answer failed the re-parse
 * and `PublishQualificationVersion` refused with `VETTING.RATE_CARD_REQUIRED` however good the card was — the
 * published global card for `qualification` matches 17's resolution exactly. Nothing here read `unit` (all three
 * call sites hardcode `'hour'`), so the key only ever existed to be wrong.
 */
export const GetRateCard = PayGetRateCard;

// ---- 18 Standing ------------------------------------------------------------------------------------------------

/** 18's own descriptors. `GetStandingStatus` had not drifted in the fields 12 reads (`activeScopes`). */
export const GetStandingStatus = StandingGetStandingStatus;

/**
 * `ListReasonCodes`: the local copy declared the answer as a bare **array** of codes, where 18 answers
 * `{ version, codes }`, so the re-parse failed and A-03 offered only 12's own built-in reason codes and never the
 * published taxonomy's.
 */
export const ListReasonCodes = StandingListReasonCodes;

/**
 * **Owner gap, reported to 18; narrowed on purpose until it is closed.** 18's published `GetConflictExclusions`
 * takes `caseType` from `CONFLICT_CASE_TYPES` (`account_review`, `appeal`, `promotion_application`, `ts_case`,
 * `challenge`). 12 decides on `application` and `qualification_attempt` cases (12 §4.1, 18 §4.4 step 0), neither of
 * which 18 registers, so every call here fails input validation inside 18 and — because the conflict check fails
 * closed — `DraftVettingDecision`, `DecideApplication`, `ApproveVettingDecision`, `RequestMoreInformation`,
 * `AssignApplication`, `ConfirmCapacityWaitlist` and `IssueQualificationResult` all refuse with `dependency`. That
 * is the whole human decision path of module 12. 18 owes the two case types.
 *
 * The answer shape below is 18's (a bare array of `{ userId, rule, … }`): the local copy said
 * `{ excludedUserIds, rules }`, so even once the case types land the re-parse would have failed next.
 */
export const GetConflictExclusions = queryDescriptor({
  name: 'standing.GetConflictExclusions',
  input: z.object({ caseType: z.enum(['application', 'qualification_attempt']), caseId: id }),
  output: z.array(z.object({ userId: id, rule: z.string() })),
});

/**
 * **Owner gap, reported to 18.** 18's published `GetDecisionRecord` answers the DR **card**, which carries
 * `actorKind` and `actorRole` but deliberately no actor user id ("names are not part of the card", D-40). 12 needs
 * the deciding user id for its own append-only `decided_by` column when it reinstates an application after an
 * appeal (`ApplyAppealOutcome`) or revises a result from a challenge (`ReviseQualificationResult`), and has no
 * other source for it. 18 owes a system-only answer for that; both call sites fail closed meanwhile.
 *
 * The input key is 18's (`decisionRecord`, which takes an id or a `DR-…` ref); the local copy said
 * `decisionRecordId`, so every call failed input validation inside 18 before the missing actor could even matter.
 */
export const GetDecisionRecord = queryDescriptor({
  name: 'standing.GetDecisionRecord',
  input: z.object({ decisionRecord: id }),
  output: z.object({ decisionRecordId: id, ref: z.string(), action: z.string(), actorUserId: id.nullable().optional() }).nullable(),
});

// ---- 22 Communications ------------------------------------------------------------------------------------------

/**
 * 22's own descriptor. The local copy named the template key `notificationType`; 22's input key is `typeKey`, so
 * every render failed input validation inside 22 and every S-25 notice fell back to 12's own plain-text snapshot.
 * 22 also answers `subject: string | null` (the local copy required a string), a `facts` table and
 * `htmlBody: string | null` rather than an optional key.
 */
export const RenderPractitionerNotice = CommsRenderPractitionerNotice;

// ---- 23 Content --------------------------------------------------------------------------------------------------

/**
 * 23's own descriptor. 23 answers `null` when the document has no version in force, which the local copy's object
 * shape could not parse, and takes `documentKey` from `LEGAL_DOCUMENT_KEYS` rather than any string (C19: the
 * agreement beside the Apply button must be the version in force).
 */
export const GetLegalDocument = ContentGetLegalDocument;

// ---- The calling helper -----------------------------------------------------------------------------------------

export type Upstream<T> = { readonly available: true; readonly value: T } | { readonly available: false; readonly code: string };

class UpstreamFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Calls an upstream query inside a SAVEPOINT, so a failing statement in the owner's SQL cannot abort the calling
 * command's transaction; a missing registration or an unreadable answer is `available: false`, never a throw.
 * Call it in the actor's base role (before `ctx.asWriter`), as the owner's RLS expects.
 */
export async function callUpstream<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<Upstream<z.output<D['output']>>> {
  try {
    const value = await sql(tx).savepoint(async () => {
      const result = await query(descriptor, tx, input);
      if (!result.ok) throw new UpstreamFailure(result.error.code);
      return result.value as unknown;
    });
    const parsed = descriptor.output.safeParse(value);
    return parsed.success ? { available: true, value: parsed.data as z.output<D['output']> } : { available: false, code: 'VETTING.DEPENDENCY_UNAVAILABLE' };
  } catch (error) {
    return { available: false, code: error instanceof UpstreamFailure ? error.code : 'VETTING.DEPENDENCY_UNAVAILABLE' };
  }
}
