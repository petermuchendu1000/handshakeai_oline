/**
 * Typed query descriptors for module 14 (33 §2.4 step 1), hand-written beside the generated names. Other modules and
 * the web app call staffing queries through these (`ctx.query(GetPlacementTerms, tx, input)`); staffing registers
 * the implementations (`defineQuery(descriptor, …)` in `modules/staffing/src/queries/`).
 *
 * Shapes follow 14 §5.2. Money is integer minor units as decimal strings (00 §7.1); dates are civil `YYYY-MM-DD` in
 * the stated zone, instants ISO with offset (00 §7.2). Lab-facing outputs carry counts only (X10, C20); a count below
 * the suppression threshold is `null` ("fewer than 5").
 */
import { queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';
import { factsQueryInputSchema, factsQueryOutputSchema } from '../comms/descriptors';

const uuid = z.uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string().min(20);
const minor = z.string().regex(/^(0|[1-9][0-9]*)$/);
const rateUnit = z.enum(['hour', 'brief', 'item', 'review', 'module']);
const money = z.object({ amountMinor: minor, currency: z.string().regex(/^[A-Z]{3}$/) });

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), which is the
 * opposite of the rule a chosen input gets. Checked against the registry before deciding: `executeQuery`
 * (`packages/kernel/src/query.ts`) runs `descriptor.output.safeParse(result.value)` and returns `output.data`,
 * so a transform in an output is not cosmetic — the reader is handed the coerced value and no renderer can be
 * passed a zone `Intl.DateTimeFormat` throws on. A refusal there becomes `outputInvalid`, which fails the whole
 * query for a reader that did not write the row and cannot fix it, over one stored string that only decides how
 * a date reads. Inputs are where a zone is refused; the owning module does that at the write.
 */
const timeZone = timeZoneOrUtcSchema;
/** A suppressed count: null below the threshold (suppressSmallN, X10). */
const suppressed = z.number().int().min(0).nullable();

export const matchReasonSchema = z.object({ code: z.string(), params: z.record(z.string(), z.union([z.string(), z.number()])), audience: z.enum(['practitioner', 'staff', 'both']) });
export const gateResultSchema = z.object({ gate: z.string(), passed: z.boolean(), reasons: z.array(matchReasonSchema) });

const panelFacts = z.object({
  panelId: uuid,
  slug: z.string(),
  displayNameKey: z.string(),
  intakeStatus: z.enum(['open', 'waitlist_only', 'closed']),
  forecastStatus: z.enum(['current', 'stale', 'none']),
  /** LG-WAIT: never shorter than computed; null shows "No forecast yet". */
  publishedExpectedOn: isoDate.nullable(),
});

// ---- public and practitioner --------------------------------------------------------------------------------------

/** `GetPanelStatus` (M-03, M-04, M-19, M-18): public facts of one listed panel. */
export const GetPanelStatus = queryDescriptor({
  name: 'staffing.GetPanelStatus',
  input: z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/) }),
  output: z.object({ panel: panelFacts.nullable(), asOf: instant }),
});

/** `GetPanelOutlook` (E-19, W-07, E-05, E-15): own memberships with expected dates, and the listed panels. */
export const GetPanelOutlook = queryDescriptor({
  name: 'staffing.GetPanelOutlook',
  input: z.object({}),
  output: z.object({
    memberships: z.array(panelFacts.extend({ membershipId: uuid, status: z.enum(['admitted', 'waitlisted', 'inactive']), expectedAdmissionOn: isoDate.nullable(), admittedAt: instant.nullable(), waitlistOrderRule: z.enum(['first_come', 'sub_field_need']).nullable() })),
    panels: z.array(panelFacts),
    asOf: instant,
  }),
});

const actionItem = z.object({ kind: z.enum(['offer', 'signature', 'onboarding', 'notice']), id: uuid, ref: z.string().nullable(), title: z.string(), dueAt: instant.nullable() });
const engagementCard = z.object({
  placementId: uuid,
  offerId: uuid,
  engagementId: uuid,
  title: z.string(),
  sectorLabel: z.string(),
  status: z.enum(['onboarding', 'active', 'ending', 'ended']),
  lockedRate: money,
  rateUnit,
  noticeDays: z.number().int(),
  startOn: isoDate,
  plannedEndOn: isoDate.nullable(),
  endedOn: isoDate.nullable(),
  monitoringPolicy: z.string(),
  stepsDone: z.number().int(),
  stepsTotal: z.number().int(),
});

/** `GetPractitionerHome` (E-15): staffing's sections; other modules' sections are composed by the page. */
export const GetPractitionerHome = queryDescriptor({
  name: 'staffing.GetPractitionerHome',
  input: z.object({}),
  output: z.object({ actionNeeded: z.array(actionItem), engagements: z.array(engagementCard), openOffers: z.number().int(), asOf: instant }),
});

/** `ListEngagements` (E-35 thin engagement list): own placements, newest first. */
export const ListOwnEngagements = queryDescriptor({
  name: 'staffing.ListOwnEngagements',
  input: z.object({}),
  output: z.object({ engagements: z.array(engagementCard) }),
});

const boardItem = z.object({
  engagementId: uuid,
  slug: z.string(),
  title: z.string(),
  sectorLabel: z.string(),
  rate: z.object({ amountMinor: minor, currency: z.string(), unit: rateUnit }),
  postedAt: z.string(),
  eligibilityClass: z.number().int().min(0).max(3),
  reasons: z.array(matchReasonSchema),
  stepsDone: z.number().int(),
  stepsTotal: z.number().int(),
  paysLess: z.boolean(),
  hiddenBelowMinimum: z.boolean(),
});

/** `ListBoardForPractitioner` (E-16): open listings with the live explanation for the signed-in practitioner. */
export const ListBoardForPractitioner = queryDescriptor({
  name: 'staffing.ListBoardForPractitioner',
  input: z.object({ showBelowMinimum: z.boolean().default(false), openToMe: z.boolean().default(true) }),
  output: z.object({
    status: z.enum(['ok', 'listings_unavailable', 'no_features']),
    items: z.array(boardItem),
    hiddenBelowMinimum: z.number().int(),
    policyVersionNo: z.number().int().nullable(),
  }),
});

/** `GetMatchExplanation` (E-16, E-19): own outcome of the latest run, unmet reasons with fix links, counts ≥ 5 only. */
export const GetMatchExplanation = queryDescriptor({
  name: 'staffing.GetMatchExplanation',
  input: z.object({ engagementId: uuid, practitionerId: uuid.optional() }),
  output: z.object({
    status: z.enum(['not_evaluated', 'eligible', 'ineligible', 'offered']),
    unmet: z.array(gateResultSchema),
    reasons: z.array(matchReasonSchema),
    preferredMet: z.number().int(),
    preferredTotal: z.number().int(),
    daysWaiting: z.number().int(),
    stepsDone: z.number().int(),
    stepsTotal: z.number().int(),
    placesOpen: suppressed,
    offeredN: suppressed,
    offeredAllPreferredN: suppressed,
  }),
});

const documentEntry = z.object({ kind: z.string(), versionRef: z.string(), sha256: z.string(), summaryVersionRef: z.string(), pages: z.number().int(), signed: z.boolean(), countersigned: z.boolean() });

/** `GetOffer` (E-17): the offer, current terms, diff vs the previous revision, reasons for the offer. */
export const GetOffer = queryDescriptor({
  name: 'staffing.GetOffer',
  input: z.object({ offerId: uuid }),
  output: z.object({
    offerId: uuid,
    ref: z.string(),
    status: z.enum(['draft', 'sent', 'accepted', 'declined', 'expired', 'withdrawn']),
    revisionNo: z.number().int(),
    terms: z.record(z.string(), z.unknown()),
    termsSha256: z.string(),
    changedFields: z.array(z.string()),
    previousTerms: z.record(z.string(), z.unknown()).nullable(),
    paysLess: z.boolean(),
    paysLessComparedRateMinor: minor.nullable(),
    belowPrivateMinimum: z.boolean(),
    expiresAt: instant.nullable(),
    sentAt: instant.nullable(),
    acceptedAt: instant.nullable(),
    withdrawnReasonCode: z.string().nullable(),
    manual: z.boolean(),
    reasons: z.array(matchReasonSchema),
    documents: z.array(documentEntry),
    placementId: uuid.nullable(),
  }),
});

/** `GetSigningDocuments` (E-18): each document's exact text (from 23), its hash and signature status. */
export const GetSigningDocuments = queryDescriptor({
  name: 'staffing.GetSigningDocuments',
  input: z.object({ offerId: uuid }),
  output: z.object({
    offerId: uuid,
    ref: z.string(),
    status: z.string(),
    signBy: instant.nullable(),
    termsSha256: z.string(),
    documents: z.array(documentEntry.extend({ html: z.string().nullable(), summaryHtml: z.string().nullable(), textAvailable: z.boolean() })),
    placementId: uuid.nullable(),
  }),
});

const stepEntry = z.object({
  kind: z.string(),
  stepGroup: z.enum(['before_first_brief', 'before_first_payout']),
  status: z.enum(['locked', 'not_started', 'in_progress', 'done', 'reused', 'not_required']),
  lockedReasonKey: z.string().nullable(),
  isPaid: z.boolean(),
  estimateMinSeconds: z.number().int().nullable(),
  estimateMaxSeconds: z.number().int().nullable(),
  reusedFromOn: isoDate.nullable(),
  dueAt: instant.nullable(),
  completedAt: instant.nullable(),
});

/** `GetOnboarding` (E-20): steps, summary and the locked terms. */
export const GetOnboarding = queryDescriptor({
  name: 'staffing.GetOnboarding',
  input: z.object({ placementId: uuid }),
  output: z.object({
    placementId: uuid,
    status: z.enum(['onboarding', 'active', 'ending', 'ended']),
    title: z.string(),
    sectorLabel: z.string(),
    lockedRate: money,
    rateUnit,
    noticeDays: z.number().int(),
    startOn: isoDate,
    timeZone,
    readyAt: instant.nullable(),
    steps: z.array(stepEntry),
    summary: z.object({ done: z.number().int(), total: z.number().int(), leftSeconds: z.number().int(), paidSeconds: z.number().int() }),
  }),
});

/** `GetPlacementTerms` (15, 16, 17 in-process; E-23): the locked terms at an instant. */
export const GetPlacementTerms = queryDescriptor({
  name: 'staffing.GetPlacementTerms',
  input: z.object({ placementId: uuid, at: instant.optional() }),
  output: z.object({
    placementId: uuid,
    practitionerId: uuid,
    engagementId: uuid,
    status: z.enum(['onboarding', 'active', 'ending', 'ended']),
    lockedRate: money,
    rateUnit,
    rateCardId: uuid,
    rateMethodVersionId: uuid,
    expectedWeeklySeconds: z.number().int(),
    maxWeeklySeconds: z.number().int(),
    noticeDays: z.number().int(),
    startOn: isoDate,
    plannedEndOn: isoDate.nullable(),
    timeZone,
    readyAt: instant.nullable(),
    rateHistory: z.array(z.object({ kind: z.string(), oldRateMinor: minor.nullable(), newRateMinor: minor.nullable(), effectiveOn: isoDate })),
  }),
});

const placementListItem = z.object({ placementId: uuid, practitionerId: uuid, engagementId: uuid, projectId: uuid, status: z.enum(['onboarding', 'active', 'ending']), startOn: isoDate, readyAt: instant.nullable() });

/** `ListActivePlacements` (10, 15, 17, 25 in-process; A-07): live placements by engagement or practitioner. */
export const ListActivePlacements = queryDescriptor({
  name: 'staffing.ListActivePlacements',
  input: z.object({ engagementId: uuid.optional(), practitionerId: uuid.optional() }),
  output: z.object({ placements: z.array(placementListItem) }),
});
/** The name before 35 R-070, kept as an alias for callers not yet renamed. */
export const ListLivePlacements = queryDescriptor({
  name: 'staffing.ListLivePlacements',
  input: z.object({ engagementId: uuid.optional(), practitionerId: uuid.optional() }),
  output: z.object({ placements: z.array(placementListItem) }),
});

/** The Practice Record's `role on the engagement` enum (19 §2.2 `record.entries.role`). */
export const PLACEMENT_ROLES = ['practitioner', 'referee', 'standards_author', 'panel_lead'] as const;
export type PlacementRole = (typeof PLACEMENT_ROLES)[number];

/**
 * `GetPlacementSummary` (19 in-process): facts for Record finalisation; pseudonymous.
 *
 * `role` is derived from `staffing.candidate_features.level` (14's own mirror of 19's level, kept by
 * `RefreshCandidateFeatures`), mapped onto 19's role enum — `senior_practitioner` is a practitioner role. 14 holds no
 * separate role column, so a practitioner with no mirrored level reads as `practitioner`
 * [decided in build: derive from the mirrored level rather than leave 19 defaulting].
 *
 * `noticeDays` is the notice actually given on the ending notice (`end_on - issued_on`) once one is issued, and the
 * placement's contractual `notice_days` before that. `upheldAfterReview` is true only for a C4 performance ending
 * (`ENG-END/quality`) that opened an account review and whose notice became `effective` rather than `withdrawn`, so
 * 19 no longer has to read the flag out of `endingReasonCategory`.
 */
export const GetPlacementSummary = queryDescriptor({
  name: 'staffing.GetPlacementSummary',
  input: z.object({ placementId: uuid }),
  output: z.object({
    placementId: uuid,
    practitionerId: uuid,
    engagementId: uuid,
    fieldId: uuid,
    role: z.enum(PLACEMENT_ROLES),
    startOn: isoDate,
    endedOn: isoDate.nullable(),
    endKind: z.string().nullable(),
    endingReasonCategory: z.string().nullable(),
    noticeDays: z.number().int().nonnegative(),
    upheldAfterReview: z.boolean(),
  }),
});

/**
 * `GetPanelField` (19 sync, 35 R-070): the field a panel belongs to, because `staffing.panel_membership.admitted`
 * carries only the panel id. System only; a panel is not tenant data.
 */
export const GetPanelField = queryDescriptor({
  name: 'staffing.GetPanelField',
  input: z.object({ panelId: uuid }),
  output: z.object({ panelId: uuid, fieldId: uuid }),
});

/**
 * `GetPanelFacts` (12 sync; 14 §5.2): a panel's own facts **by id, or by the field it serves**, for a caller that
 * is not the practitioner whose memberships `GetPanelOutlook` answers.
 *
 * 14 published a panel's name and published expected date on two surfaces only — `GetPanelOutlook`, which takes no
 * input and is `authorize: isPractitioner`, and `GetPanelStatus`, keyed by slug — so 12, whose applications carry a
 * panel **id** and whose staff and system callers are not practitioners, could reach neither. The E-05 lede showed
 * no panel name and the capacity-waitlist draft could not state the date the applicant is waiting for, which is
 * the one fact that notice is about (12 §4.1, C7).
 *
 * `fieldId` as an alternative input is what an **engagement**-target application needs: the panel an admitted
 * applicant joins is the field panel for the engagement's field, and a panel is 14's entity — 13 holds no panel
 * column and no event gives it one, so an engagement's terms cannot answer it (R-021).
 *
 * The facts are the ones `GetPanelStatus` already publishes publicly, plus the field and the as-of time of the
 * published date. A panel is network data, not tenant data, so there is nothing here to scope to a lab, and
 * nothing that names a person.
 */
export const GetPanelFacts = queryDescriptor({
  name: 'staffing.GetPanelFacts',
  input: z.object({ panelId: uuid.optional(), fieldId: uuid.optional() }),
  output: z.object({
    panel: panelFacts.extend({
      fieldId: uuid,
      /** The as-of time of `publishedExpectedOn`; null when no wait has been published (LG-WAIT). */
      publishedExpectedAsOf: instant.nullable(),
      placesRemaining: z.number().int(),
      isListed: z.boolean(),
    }).nullable(),
    asOf: instant,
  }),
});

/** `CountDirectoryViews` (v1, 19): lab directory views of a card per period; the directory is v1 (D-78). */
export const CountDirectoryViews = queryDescriptor({
  name: 'staffing.CountDirectoryViews',
  input: z.object({ practitionerId: uuid, from: isoDate, to: isoDate }),
  output: z.object({ tracked: z.boolean(), count: z.number().int().nullable() }),
});

/** `ListReferralLinks` (16, 19): referrer and invitee pairs. */
export const ListReferralLinks = queryDescriptor({
  name: 'staffing.ListReferralLinks',
  input: z.object({ practitionerId: uuid.optional() }),
  output: z.object({ pairs: z.array(z.object({ referrerPractitionerId: uuid, inviteePractitionerId: uuid, status: z.string() })) }),
});

/** `ExportPractitionerData` (10 exporter, 34 §9.4, R-125). */
export const ExportPractitionerData = queryDescriptor({
  name: 'staffing.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ parts: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) }),
});

/** `GetEndingNotice` (E-40): the notice with its facts, amendments and the wind-down inputs. */
export const GetEndingNotice = queryDescriptor({
  name: 'staffing.GetEndingNotice',
  input: z.object({ endingNoticeId: uuid }),
  output: z.object({
    endingNoticeId: uuid,
    ref: z.string(),
    placementId: uuid,
    engagementTitle: z.string(),
    kind: z.string(),
    reasonCode: z.string(),
    status: z.enum(['pending', 'blocked', 'issued', 'effective', 'withdrawn']),
    issuedOn: isoDate.nullable(),
    endOn: isoDate,
    timeZone,
    noticeDaysRequired: z.number().int(),
    noticeDaysGiven: z.number().int().nullable(),
    shortfallDays: z.number().int(),
    expectedHoursBasis: z.string(),
    expectedWeeklySecondsOffer: z.number().int(),
    expectedWeeklySecondsTrailing: z.number().int().nullable(),
    windDown: money,
    lockedRate: money,
    rateUnit,
    acknowledgedAt: instant.nullable(),
    agreedToWithdraw: z.boolean(),
    accountReviewId: uuid.nullable(),
    amendments: z.array(z.object({ amendmentNo: z.number().int(), oldEndOn: isoDate, newEndOn: isoDate, oldMinor: minor, newMinor: minor, recordedAt: instant })),
  }),
});

/** `GetReferrals` (v1, E-44): own links with caps and status tiles. */
export const GetReferrals = queryDescriptor({
  name: 'staffing.GetReferrals',
  input: z.object({}),
  output: z.object({
    links: z.array(z.object({ referralCodeId: uuid, code: z.string(), status: z.enum(['active', 'paused', 'revoked']), panelId: uuid.nullable(), engagementId: uuid.nullable(), monthlyUseCap: z.number().int(), usedThisMonth: z.number().int(), bonusTermsVersionRef: z.string() })),
    tiles: z.record(z.string(), z.number().int()),
    referrals: z.array(z.object({ referralId: uuid, status: z.string(), notEligibleReasonCode: z.string().nullable(), attributedAt: instant.nullable(), qualifiedAt: instant.nullable() })),
  }),
});

/** `GetInvite` (v1, M-18): public facts of a referral code; never the invitee's data or the referrer's id. */
export const GetInvite = queryDescriptor({
  name: 'staffing.GetInvite',
  input: z.object({ code: z.string().max(20) }),
  output: z.object({ state: z.enum(['valid', 'paused', 'revoked', 'invalid']), referrerDisplay: z.enum(['name', 'colleague_in_field']).nullable(), panel: panelFacts.nullable(), engagementId: uuid.nullable(), bonusTermsVersionRef: z.string().nullable() }),
});

/**
 * `GetWaitlistContact` (22, system): the address and the one-click tokens of a subscription at send time.
 *
 * This is a **facts query** — `notification_types.facts_query` for `staffing.waitlist_confirm` (M-19) and
 * `staffing.waitlist_opening` (M-04), both `visitor`/`requester` — so it answers 22's facts contract and nothing
 * else: 22 parses every facts query with `factsQueryOutputSchema` and a different shape is `FACTS_UNAVAILABLE`
 * (`cause: OUTPUT_SHAPE`), which means no email is rendered or sent at all. A `requester` type reads the visitor's
 * address here, never from the event (22 §3.6), so the answer carries `recipients` as well as `facts`.
 *
 * The facts are **tokens**, not paths: the template owns the link (`/waitlist/confirm?token={confirm_token}`), and
 * the token is a keyed MAC of the subscription id minted at send time, so it lives only in the email while the
 * database keeps its hash.
 */
export const GetWaitlistContact = queryDescriptor({
  name: 'staffing.GetWaitlistContact',
  input: factsQueryInputSchema,
  output: factsQueryOutputSchema,
});

// ---- system ------------------------------------------------------------------------------------------------------

/** `GetPanelCapacity` (12 sync): advisory capacity for DecideApplication (§4.1 step 1). */
export const GetPanelCapacity = queryDescriptor({
  name: 'staffing.GetPanelCapacity',
  input: z.object({ panelId: uuid }),
  output: z.object({ panelId: uuid, intakeStatus: z.enum(['open', 'waitlist_only', 'closed']), placesRemaining: z.number().int(), asOf: instant }),
});

// ---- staff -------------------------------------------------------------------------------------------------------

/** `GetCapacityPlanner` (A-05): field table, forecasts, recommendation, idle count, published waits. */
export const GetCapacityPlanner = queryDescriptor({
  name: 'staffing.GetCapacityPlanner',
  input: z.object({ panelId: uuid.optional() }),
  output: z.object({
    panels: z.array(
      panelFacts.extend({
        fieldId: uuid,
        placesRemaining: z.number().int(),
        computedExpectedOn: isoDate.nullable(),
        forecastAsOf: instant.nullable(),
        admitted: z.number().int(),
        waitlisted: z.number().int(),
        neverOffered: z.number().int(),
        idle: z.number().int().nullable(),
        placesRecommended: z.number().int().nullable(),
        intakeVersion: z.object({ versionNo: z.number().int(), placesSet: z.number().int(), waitlistOrderRule: z.string(), effectiveAt: instant }).nullable(),
        forecast: z.array(z.object({ weekOn: isoDate, signedSowSeconds: z.number().int(), pipelineWeightedSeconds: z.number().int(), capacitySeconds: z.number().int(), newPlacesForecast: z.number().int(), actualWorkedSeconds: z.number().int().nullable() })),
      }),
    ),
    asOf: instant,
  }),
});

const candidateRow = z.object({
  matchCandidateId: uuid,
  /** Pseudonym from 11 when available; never a name (Ops §0.8). */
  pseudonym: z.string().nullable(),
  eligibility: z.enum(['eligible', 'ineligible']),
  rankPosition: z.number().int().nullable(),
  status: z.string(),
  reasons: z.array(matchReasonSchema),
  unmetGates: z.array(z.string()),
  t2Band: z.number().int(),
  preferredMet: z.number().int(),
  preferredTotal: z.number().int(),
  idle: z.boolean(),
  daysWaiting: z.number().int(),
  stepsDone: z.number().int(),
  stepsTotal: z.number().int(),
  capacityFit: z.boolean(),
  belowPrivateMinimum: z.boolean(),
  promoted: z.string().nullable(),
  offerId: uuid.nullable(),
});
const offerRow = z.object({ offerId: uuid, ref: z.string(), status: z.string(), revisionNo: z.number().int(), sentAt: instant.nullable(), expiresAt: instant.nullable(), paysLess: z.boolean(), manual: z.boolean(), pseudonym: z.string().nullable() });
const placementRow = z.object({ placementId: uuid, status: z.string(), lockedRate: money, rateUnit, startOn: isoDate, lockedAt: instant, lockDecisionRecordId: uuid, pseudonym: z.string().nullable() });

/** `GetStaffing` (A-08): per engagement of a project: places, the latest run with ranked candidates, offers, roster. */
export const GetStaffing = queryDescriptor({
  name: 'staffing.GetStaffing',
  input: z.object({ projectId: uuid }),
  output: z.object({
    projectId: uuid,
    labOrgId: uuid.nullable(),
    termsAvailable: z.boolean(),
    engagements: z.array(
      z.object({
        engagementId: uuid,
        title: z.string().nullable(),
        places: z.number().int().nullable(),
        placesFilled: z.number().int(),
        openOffers: z.number().int(),
        run: z.object({ matchRunId: uuid, status: z.string(), policyVersionId: uuid, startedAt: instant, completedAt: instant.nullable(), placesOpen: z.number().int(), evaluatedN: z.number().int(), eligibleN: z.number().int(), gateFailureCounts: z.record(z.string(), z.number()), errorCode: z.string().nullable(), inputSha256: z.string().nullable() }).nullable(),
        candidates: z.array(candidateRow),
        offers: z.array(offerRow),
        placements: z.array(placementRow),
      }),
    ),
    policy: z.object({ policyVersionId: uuid, versionNo: z.number().int(), status: z.string(), gates: z.array(z.string()), tiers: z.array(z.string()), parameters: z.record(z.string(), z.number()) }).nullable(),
  }),
});

/** `ReplayMatchRun` (A-08 method tab): re-evaluation from the stored snapshot; the diff must be empty (I-14). */
export const ReplayMatchRun = queryDescriptor({
  name: 'staffing.ReplayMatchRun',
  input: z.object({ matchRunId: uuid }),
  output: z.object({ matchRunId: uuid, identical: z.boolean(), inputHashMatches: z.boolean(), differences: z.array(z.object({ practitionerRef: z.string(), stored: z.number().int().nullable(), replayed: z.number().int().nullable() })) }),
});

const noticeRow = z.object({
  endingNoticeId: uuid,
  ref: z.string(),
  placementId: uuid,
  pseudonym: z.string().nullable(),
  kind: z.string(),
  status: z.string(),
  blockedErrorCode: z.string().nullable(),
  startOn: isoDate,
  noticeDaysRequired: z.number().int(),
  issuedOn: isoDate.nullable(),
  endOn: isoDate,
  shortfallDays: z.number().int(),
  expectedHoursBasis: z.string(),
  windDown: money,
  acknowledgedAt: instant.nullable(),
});

/** `GetWindDownPlan` (A-10): live placements, batches and their calculator rows. */
export const GetWindDownPlan = queryDescriptor({
  name: 'staffing.GetWindDownPlan',
  input: z.object({ projectId: uuid }),
  output: z.object({
    projectId: uuid,
    livePlacements: z.array(z.object({ placementId: uuid, pseudonym: z.string().nullable(), status: z.string(), startOn: isoDate, plannedEndOn: isoDate.nullable(), noticeDays: z.number().int(), earliestFullNoticeOn: isoDate, lockedRate: money, rateUnit, timeZone })),
    batches: z.array(z.object({ batchId: uuid, scope: z.string(), reasonCode: z.string(), status: z.string(), requiresSecondApprover: z.boolean(), totalWindDown: money, proposedEndOn: isoDate, createdAt: instant, notices: z.array(noticeRow) })),
  }),
});

// ---- lab ---------------------------------------------------------------------------------------------------------

const criterion = z.record(z.string(), z.unknown());

/** `GetPanelBuilder` (L-07, L-04): the spec, funnel counts per must row and forming stages; counts only (C20, X10). */
export const GetPanelBuilder = queryDescriptor({
  name: 'staffing.GetPanelBuilder',
  input: z.object({ projectId: uuid }),
  output: z.object({
    projectId: uuid,
    projectAvailable: z.boolean(),
    fieldId: uuid.nullable(),
    spec: z.object({ panelSpecId: uuid, versionNo: z.number().int(), status: z.enum(['draft', 'confirmed', 'superseded']), placesNeeded: z.number().int(), targetReadyOn: isoDate.nullable(), confirmedAt: instant.nullable() }).nullable(),
    confirmedVersionNo: z.number().int().nullable(),
    rows: z.array(z.object({ position: z.number().int(), kind: z.string(), strength: z.enum(['must', 'preferred']), criterion, verificationMethodLabelKey: z.string().nullable(), cumulativePool: suppressed })),
    compositionTargets: z.array(z.object({ category: z.string(), targetShareBps: z.number().int() })),
    stages: z.object({ admitted: suppressed, withAvailability: suppressed, invited: suppressed, onboarding: suppressed, ready: suppressed, active: suppressed }),
    poolAvailable: z.boolean(),
  }),
});

/** `GetEngagementStaffingCounts` (L-04, M-04, M-05; 13): stage counts of one engagement, suppressed. */
export const GetEngagementStaffingCounts = queryDescriptor({
  name: 'staffing.GetEngagementStaffingCounts',
  input: z.object({ engagementId: uuid, labOrgId: uuid }),
  output: z.object({ openOffers: z.number().int(), onboarding: z.number().int(), active: z.number().int(), noticeGiven: z.number().int(), ended: z.number().int(), earlyEndings: suppressed }),
});

/** `GetDirectory` (v1, L-08, L-09): pseudonymous cards only under a named-panel contract (D-78); aggregates otherwise. */
export const GetDirectory = queryDescriptor({
  name: 'staffing.GetDirectory',
  input: z.object({ fieldId: uuid.optional(), pseudonym: z.string().optional() }),
  output: z.object({ contract: z.enum(['none', 'named_panel']), cards: z.array(z.object({ pseudonym: z.string(), level: z.string(), fields: z.array(z.string()), verifiedCredentialCount: z.number().int() })), aggregates: z.object({ admitted: suppressed, withAvailability: suppressed }) }),
});
