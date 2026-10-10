/**
 * Queries of other modules as vetting calls them: through the query registry by name, never by importing the
 * module (33 §2.4). `@pantheons/contracts/<schema>` publishes names only today, so each descriptor mirrors the
 * owner's documented signature (module doc §5.2) and every answer is re-parsed leniently here. An owner that has
 * not registered its query, or answers in a shape this module cannot read, is reported as `unavailable`, and each
 * caller applies the failure rule its document states (fail closed, waitlist only, "unavailable since").
 * Owners: move these descriptors into the contracts package and this file imports them (reported).
 */
import { queryDescriptor, type DbTransaction, type QueryCaller, type AnyQueryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { GetRateCard as PayGetRateCard } from '@pantheons/contracts/pay';
import { sql } from './rows';

const id = z.string().min(1);
const loose = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

// ---- 11 Practitioner Profile -------------------------------------------------------------------------------------

export const ReusableStepKind = z.enum(['profile', 'credentials', 'availability', 'identity', 'work_authorisation', 'phone', 'background_check']);
export const ReusableStepFact = loose({
  kind: ReusableStepKind,
  status: z.enum(['not_started', 'in_progress', 'waiting', 'needs_attention', 'done', 'unverifiable']),
  doneAt: z.string().nullable().optional(),
  reusableUntil: z.string().nullable().optional(),
  blockingReason: z.string().nullable().optional(),
  waitingDetailKey: z.string().nullable().optional(),
});
/** 11 §5.2 `GetReusableSteps` (12, 14 sync): per step kind status, done_at, reusable_until, blocking_reason. */
export const GetReusableSteps = queryDescriptor({
  name: 'profile.GetReusableSteps',
  input: z.object({ practitionerId: id }),
  output: loose({ steps: z.array(ReusableStepFact), residenceCountryCode: z.string().nullable().optional() }),
});

/** 11 §5.2 `GetTaxonomy` (public): current published fields. */
export const GetTaxonomy = queryDescriptor({
  name: 'profile.GetTaxonomy',
  input: z.object({}),
  output: loose({ versionNo: z.number().optional(), fields: z.array(loose({ id, slug: z.string(), label: z.string(), parentId: z.string().nullable().optional() })) }),
});

/** 11 §5.2 `GetVerificationStatus` (12; staff): per credential status and method; identity and work-auth status. */
export const GetVerificationStatus = queryDescriptor({
  name: 'profile.GetVerificationStatus',
  input: z.object({ practitionerId: id }),
  output: loose({
    credentials: z.array(loose({ id, label: z.string(), status: z.string(), method: z.string().nullable().optional(), verifiedOn: z.string().nullable().optional() })),
    identityStatus: z.string().nullable().optional(),
    workAuthorisationStatus: z.string().nullable().optional(),
  }),
});

/** 11 §5.2 `GetProfile` (staff masked): headline, entries, fields, languages. */
export const GetProfile = queryDescriptor({
  name: 'profile.GetProfile',
  input: z.object({ practitionerId: id }),
  output: loose({
    headline: z.string().nullable().optional(),
    yearsOfPractice: z.number().nullable().optional(),
    currentRole: z.string().nullable().optional(),
    languages: z.array(z.string()).optional(),
    fields: z.array(z.string()).optional(),
  }),
});

// ---- 13 Labs ------------------------------------------------------------------------------------------------------

/** 13 §5.2 `GetEngagementTerms` (12 system): status, field, panel, requirement bar, accepted qualifications. */
export const GetEngagementTerms = queryDescriptor({
  name: 'labs.GetEngagementTerms',
  input: z.object({ engagementId: id }),
  output: loose({
    engagementId: id,
    labOrgId: id,
    status: z.string(),
    title: z.string().nullable().optional(),
    fieldId: id,
    panelId: id.nullable().optional(),
    closedOn: z.string().nullable().optional(),
    backgroundCheckRequired: z.boolean().optional(),
    workAuthorisationRequired: z.boolean().optional(),
    phoneRequired: z.boolean().optional(),
    requirementVersionNo: z.number().optional(),
  }),
});

/** 13 §5.2 `GetStandardVersion`: version status (publish guard: `live` or `scheduled`). */
export const GetStandardVersion = queryDescriptor({
  name: 'labs.GetStandardVersion',
  input: z.object({ standardVersionId: id }),
  output: loose({ status: z.string(), versionLabel: z.string().nullable().optional() }),
});

// ---- 14 Staffing ------------------------------------------------------------------------------------------------

/** 14 §5.2 `GetPanelCapacity` (12 sync): intake_status, places_remaining, as_of. */
export const GetPanelCapacity = queryDescriptor({
  name: 'staffing.GetPanelCapacity',
  input: z.object({ panelId: id }),
  output: loose({ intakeStatus: z.enum(['open', 'waitlist_only', 'closed']), placesRemaining: z.number().int(), asOf: z.string() }),
});

/** 14 §5.2 `GetPanelOutlook`: panel status, field, expected wait, membership state. */
export const GetPanelOutlook = queryDescriptor({
  name: 'staffing.GetPanelOutlook',
  input: z.object({ panelId: id }),
  output: loose({
    panelId: id,
    fieldId: id,
    name: z.string().nullable().optional(),
    intakeStatus: z.enum(['open', 'waitlist_only', 'closed']),
    expectedWaitText: z.string().nullable().optional(),
    expectedOpeningOn: z.string().nullable().optional(),
    membershipStatus: z.string().nullable().optional(),
  }),
});

// ---- 16 Quality -------------------------------------------------------------------------------------------------

/** 16 §5.2 `GetReviewOutcomesForAttempt` (12): per-brief criterion bands, reasons, clauses, Referee roles. */
export const GetReviewOutcomesForAttempt = queryDescriptor({
  name: 'quality.GetReviewOutcomesForAttempt',
  input: z.object({ attemptId: id }),
  output: loose({
    reviews: z.array(
      loose({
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

/** 16 §5.2 `GetRefereeEligibilityForField`: whether a practitioner is an active Referee in a field (or its parent). */
export const GetRefereeEligibilityForField = queryDescriptor({
  name: 'quality.GetRefereeEligibilityForField',
  input: z.object({ practitionerId: id, fieldId: id }),
  output: loose({ eligible: z.boolean(), levelLabel: z.string().nullable().optional() }),
});

// ---- 15 Work ----------------------------------------------------------------------------------------------------

/** 15 §5.2 `GetQualificationRun`: the attempt's briefs and their states. */
export const GetQualificationRun = queryDescriptor({
  name: 'work.GetQualificationRun',
  input: z.object({ attemptId: id }),
  output: loose({
    briefs: z.array(loose({ briefId: id, status: z.string(), submittedAt: z.string().nullable().optional() })),
    loggedSeconds: z.number().int().nonnegative().optional(),
  }),
});

// ---- 17 Pay -----------------------------------------------------------------------------------------------------

/**
 * 17 §5.2 `GetRateCard(pay_subject, field_id, level, pay_location_group, at)` (35 R-100) — **17's own descriptor**.
 *
 * The local copy this replaces required a `unit` key. 17 answers `rateUnit`, so every answer failed the re-parse
 * and `PublishQualificationVersion` refused with `VETTING.RATE_CARD_REQUIRED` however good the card was — the
 * published global card for `qualification` matches 17's resolution exactly. Nothing here read `unit` (all three
 * call sites hardcode `'hour'`), so the key only ever existed to be wrong. 17 validates the answer against its own
 * descriptor, so a local restatement is a runtime defect and not a type error; importing makes the next one a
 * build break.
 */
export const GetRateCard = PayGetRateCard;

// ---- 18 Standing ------------------------------------------------------------------------------------------------

/** 18 §5.2 `GetStandingStatus`: status, access mode, active restriction scopes. */
export const GetStandingStatus = queryDescriptor({
  name: 'standing.GetStandingStatus',
  input: z.object({ practitionerId: id }),
  output: loose({ status: z.string(), accessMode: z.string().optional(), activeScopes: z.array(z.string()).default([]) }),
});

/** 18 §5.2 `GetConflictExclusions` (35 R-085): people excluded from deciding a case. */
export const GetConflictExclusions = queryDescriptor({
  name: 'standing.GetConflictExclusions',
  input: z.object({ caseType: z.string(), caseId: id }),
  output: loose({ excludedUserIds: z.array(id), rules: z.array(loose({ userId: id, rule: z.string() })).optional() }),
});

/** 18 §5.2 `GetDecisionRecord`: the DR's actor (appeal reviewer) and reference. */
export const GetDecisionRecord = queryDescriptor({
  name: 'standing.GetDecisionRecord',
  input: z.object({ decisionRecordId: id }),
  output: loose({ decisionRecordId: id, ref: z.string(), actorUserId: id.nullable(), action: z.string() }),
});

/** 18 §5.2 `ListReasonCodes`: codes of the published taxonomy version with labels. */
export const ListReasonCodes = queryDescriptor({
  name: 'standing.ListReasonCodes',
  input: z.object({ family: z.string() }),
  output: z.array(loose({ family: z.string(), code: z.string(), label: z.string().optional() })),
});

// ---- 22 Communications ------------------------------------------------------------------------------------------

/** 22 §5.2 `RenderPractitionerNotice` (sync, inside the deciding transaction). */
export const RenderPractitionerNotice = queryDescriptor({
  name: 'comms.RenderPractitionerNotice',
  input: z.object({ notificationType: z.string(), locale: z.string(), facts: z.record(z.string(), z.unknown()) }),
  output: loose({ templateVersionId: id, subject: z.string(), textBody: z.string(), htmlBody: z.string().optional(), bodySha256: z.string() }),
});

// ---- 23 Content --------------------------------------------------------------------------------------------------

/** 23 §5.2 `GetLegalDocument`: the version in force (C19: the agreement beside the Apply button). */
export const GetLegalDocument = queryDescriptor({
  name: 'content.GetLegalDocument',
  input: z.object({ documentKey: z.string() }),
  output: loose({ versionId: id, versionLabel: z.string().nullable().optional() }),
});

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
