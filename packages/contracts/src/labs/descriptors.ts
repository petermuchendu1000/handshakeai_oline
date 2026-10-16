/**
 * Typed query descriptors for module 13 (13 §5.2; 33 §2.4 step 1), hand-written beside the generated names. Other
 * modules and the web app call labs queries through these (`ctx.query(GetEngagementTerms, tx, input)`); 13 registers
 * the implementations (`defineQuery(descriptor, …)` in `modules/labs/src/queries/`). Lab-facing outputs carry no
 * practitioner identifier, per-person time or per-person amount (X10, C20, D-07); counts are small-n suppressed
 * (null below 5) where a lab reads them.
 */
import { queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), the opposite of
 * the rule a chosen input gets. See ADR-0037. `executeQuery` returns `output.data`, so the coercion is what the
 * reader is handed and no renderer can be passed a zone `Intl.DateTimeFormat` throws on; a refusal would instead
 * fail the whole query for a reader that did not write the row and cannot fix it, over one stored string that
 * only decides how a date reads. The owning module refuses a bad zone at the write.
 */
const timeZone = timeZoneOrUtcSchema;

const uuid = z.uuid();
const instant = z.string();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const minor = z.string().regex(/^-?\d+$/);
const nullableCount = z.number().int().nonnegative().nullable();

export const PROJECT_PHASES = ['scoping', 'contracting', 'panel_forming', 'pilot', 'production', 'winding_down', 'complete'] as const;
const phase = z.enum(PROJECT_PHASES);

const projectSummary = z.object({
  projectId: uuid,
  labOrgId: uuid,
  name: z.string(),
  codeName: z.string(),
  phase,
  phaseEnteredAt: instant,
  isPaused: z.boolean(),
  pauseDecideByAt: instant.nullable(),
  securityTier: z.string(),
  archivedAt: instant.nullable(),
  createdAt: instant,
});

const figure = z.object({ value: z.number().nullable(), asOf: z.string().nullable(), available: z.boolean() });

// ------------------------------------------------------------------------------------------------------------------
// Lab portal: org home, scope, project
// ------------------------------------------------------------------------------------------------------------------
export const GetOrgHome = queryDescriptor({
  name: 'labs.GetOrgHome',
  input: z.object({}),
  output: z.object({
    labOrgId: uuid,
    orgName: z.string(),
    orgStatus: z.string(),
    sectorLabel: z.string(),
    decisions: z.array(z.object({ kind: z.enum(['sow_signature', 'standard_approval', 'scope_returned']), projectId: uuid, projectName: z.string(), objectId: uuid, label: z.string(), dueAt: instant.nullable() })),
    projects: z.array(projectSummary.extend({ engagementsOpen: z.number().int(), standardVersionLabel: z.string().nullable(), scopeStatus: z.string().nullable(), scopeCompletionBps: z.number().int().nullable() })),
    showSpend: z.boolean(),
    spend: z.object({ currency: z.string(), thisMonthMinor: minor, committedMinor: minor }).nullable(),
    recentActivity: z.array(z.object({ at: instant, projectId: uuid, kind: z.string(), from: z.string().nullable(), to: z.string().nullable(), actorKind: z.string() })),
  }),
});

export const GetProjectScope = queryDescriptor({
  name: 'labs.GetProjectScope',
  input: z.object({ projectId: uuid }),
  output: z.object({
    scopeId: uuid,
    projectId: uuid,
    projectName: z.string(),
    status: z.enum(['draft', 'submitted', 'in_review', 'returned', 'accepted', 'withdrawn']),
    currentStep: z.string(),
    completionBps: z.number().int(),
    returnedReason: z.string().nullable(),
    submittedAt: instant.nullable(),
    dpaAccepted: z.boolean(),
    replyByAt: instant.nullable(),
    steps: z.array(z.object({ stepKey: z.string(), answers: z.record(z.string(), z.unknown()), isComplete: z.boolean(), missing: z.array(z.string()), lockVersion: z.number().int(), updatedAt: instant })),
  }),
});

export const GetScopeImpact = queryDescriptor({
  name: 'labs.GetScopeImpact',
  input: z.object({ projectId: uuid }),
  output: z.object({
    pool: z.object({ verified: nullableCount, activeLast30Days: nullableCount, available: nullableCount, asOf: z.string().nullable() }).nullable(),
    ramp: z.record(z.string(), z.unknown()).nullable(),
    ceiling: figure.nullable(),
    typicalMinutes: figure.nullable(),
    advisories: z.array(z.enum(['target_above_ceiling', 'pool_below_need', 'protected_assignments'])),
    priceBandShown: z.boolean(),
    unavailable: z.array(z.string()),
  }),
});

const engagementChip = z.object({ engagementId: uuid, title: z.string(), status: z.string(), noticeDays: z.number().int(), rateMinor: minor, rateUnit: z.string(), currency: z.string(), monitoringPolicy: z.string(), windDownBilling: z.string() });

export const GetProject = queryDescriptor({
  name: 'labs.GetProject',
  input: z.object({ projectId: uuid }),
  output: z.object({
    project: projectSummary.extend({ pauseReason: z.string().nullable(), pausedAt: instant.nullable(), plannedStartOn: date.nullable(), plannedEndOn: date.nullable(), poNumber: z.string().nullable(), lockVersion: z.number().int(), contentRetentionDays: z.number().int(), contentDeletedAt: instant.nullable(), timeZone }),
    phaseHistory: z.array(z.object({ changeKind: z.string(), fromPhase: z.string().nullable(), toPhase: z.string().nullable(), cause: z.string(), actorKind: z.string(), recordedAt: instant })),
    setup: z.object({ sowSigned: z.boolean(), standardLive: z.boolean(), workflowActive: z.boolean(), panelSpecConfirmed: z.boolean(), scopeStatus: z.string().nullable() }),
    standards: z.array(z.object({ standardId: uuid, title: z.string(), liveVersionLabel: z.string().nullable(), pending: z.array(z.object({ releaseId: uuid, versionLabel: z.string(), changeType: z.string(), effectiveAt: instant, graceEndsAt: instant, status: z.string() })) })),
    engagements: z.array(engagementChip),
    currentSow: z.object({ sowId: uuid, status: z.string(), latestVersionId: uuid.nullable(), latestVersionNo: z.number().int().nullable(), latestStatus: z.string().nullable() }).nullable(),
    workflowId: uuid.nullable(),
  }),
});

// ------------------------------------------------------------------------------------------------------------------
// SOW
// ------------------------------------------------------------------------------------------------------------------
const sowClause = z.object({ clauseKey: z.string(), section: z.string(), heading: z.string(), legalText: z.string(), plainSummary: z.string() });

export const GetSow = queryDescriptor({
  name: 'labs.GetSow',
  input: z.object({ projectId: uuid.optional(), sowVersionId: uuid.optional() }),
  output: z.object({
    sowId: uuid,
    projectId: uuid,
    title: z.string(),
    kind: z.string(),
    lineageStatus: z.string(),
    version: z.object({
      sowVersionId: uuid,
      versionNo: z.number().int(),
      status: z.string(),
      contentSha256: z.string().nullable(),
      sentAt: instant.nullable(),
      signedAt: instant.nullable(),
      updatedAt: instant,
      clauses: z.array(sowClause),
      terms: z.record(z.string(), z.unknown()),
      windDownEstimateMinor: minor.nullable(),
      windDownEstimateAsOf: instant.nullable(),
      payShare: z.object({ mode: z.string(), bps: z.number().int().nullable(), bandMinBps: z.number().int().nullable(), bandMaxBps: z.number().int().nullable() }),
      requiredLabSignatures: z.number().int(),
    }),
    versions: z.array(z.object({ sowVersionId: uuid, versionNo: z.number().int(), status: z.string(), sentAt: instant.nullable() })),
    signatures: z.array(z.object({ party: z.string(), signerRole: z.string(), method: z.string(), typedName: z.string().nullable(), signerTitle: z.string().nullable(), recordedAt: instant, isOwn: z.boolean() })),
    comments: z.array(z.object({ commentId: uuid, clauseKey: z.string(), parentCommentId: uuid.nullable(), authorSide: z.enum(['lab_member', 'staff']), body: z.string(), isChangeRequest: z.boolean(), resolvedAt: instant.nullable(), createdAt: instant, versionNo: z.number().int() })),
    countersignaturePending: z.boolean(),
  }),
});

export const GetSowDiff = queryDescriptor({
  name: 'labs.GetSowDiff',
  input: z.object({ fromVersionId: uuid, toVersionId: uuid }),
  output: z.object({ rows: z.array(z.object({ clauseKey: z.string(), heading: z.string(), change: z.enum(['added', 'removed', 'modified', 'unchanged']), before: sowClause.nullable(), after: sowClause.nullable() })) }),
});

// ------------------------------------------------------------------------------------------------------------------
// Standards and training
// ------------------------------------------------------------------------------------------------------------------
const clause = z.object({ clauseId: uuid, clauseKey: z.string(), number: z.string(), parentClauseKey: z.string().nullable(), kind: z.string(), title: z.string(), body: z.unknown(), appliesToBriefTypes: z.array(z.string()), sortOrder: z.number().int(), changeMarker: z.string(), draftRevision: z.number().int() });
const releaseInfo = z.object({ releaseId: uuid, changeType: z.string(), reasonForPractitioners: z.string(), publishedAt: instant, effectiveAt: instant, graceEndsAt: instant, status: z.string(), withdrawalReason: z.string().nullable() });

export const ListStandardVersions = queryDescriptor({
  name: 'labs.ListStandardVersions',
  input: z.object({ projectId: uuid }),
  output: z.object({
    standards: z.array(z.object({
      standardId: uuid, title: z.string(), slug: z.string(), status: z.string(), liveVersionId: uuid.nullable(),
      versions: z.array(z.object({ standardVersionId: uuid, versionLabel: z.string(), status: z.string(), authorActorKind: z.string(), effectiveAt: instant.nullable(), contentSha256: z.string().nullable(), approvals: z.object({ lab: z.boolean(), platform: z.boolean(), legal: z.boolean() }), release: releaseInfo.nullable() })),
    })),
  }),
});

export const GetStandardVersion = queryDescriptor({
  name: 'labs.GetStandardVersion',
  input: z.object({ standardVersionId: uuid.optional(), standardId: uuid.optional(), headerOnly: z.boolean().default(false) }),
  output: z.object({
    standardId: uuid, standardVersionId: uuid, title: z.string(), versionLabel: z.string(), status: z.string(), projectId: uuid, contentSha256: z.string().nullable(),
    scoringScheme: z.unknown(), proposedChangeType: z.string().nullable(), changeSummary: z.string().nullable(), basedOnVersionId: uuid.nullable(),
    release: releaseInfo.nullable(), clauses: z.array(clause), contentDeleted: z.boolean(),
    comments: z.array(z.object({ commentId: uuid, clauseKey: z.string().nullable(), kind: z.string(), authorActorKind: z.string(), body: z.string(), resolvedAt: instant.nullable(), createdAt: instant })),
  }),
});

export const GetStandardDiff = queryDescriptor({
  name: 'labs.GetStandardDiff',
  input: z.object({ standardVersionId: uuid, againstVersionId: uuid.optional() }),
  output: z.object({
    fromVersionLabel: z.string().nullable(), toVersionLabel: z.string(), release: releaseInfo.nullable(),
    rows: z.array(z.object({ clauseKey: z.string(), change: z.enum(['added', 'removed', 'modified', 'unchanged']), number: z.string().nullable(), title: z.string().nullable(), before: z.unknown(), after: z.unknown() })),
  }),
});

export const GetPinnedStandard = queryDescriptor({
  name: 'labs.GetPinnedStandard',
  input: z.object({ standardVersionId: uuid }),
  output: z.object({ standardVersionId: uuid, standardId: uuid, title: z.string(), versionLabel: z.string(), status: z.string(), clauses: z.array(clause) }),
});

export const GetStandardChangeImpact = queryDescriptor({
  name: 'labs.GetStandardChangeImpact',
  input: z.object({ standardVersionId: uuid }),
  output: z.object({
    clausesChanged: z.number().int(), added: z.number().int(), removed: z.number().int(), modified: z.number().int(),
    affectedEngagements: z.number().int(), practitionersToNotify: nullableCount, inFlightBriefs: nullableCount,
    proposedChangeType: z.string().nullable(), minimumGraceDays: z.number().int().nullable(), earliestEffectiveAt: instant.nullable(), unavailable: z.array(z.string()),
  }),
});

export const GetTrainingModule = queryDescriptor({
  name: 'labs.GetTrainingModule',
  input: z.object({ trainingModuleId: uuid.optional(), standardVersionId: uuid.optional(), kind: z.enum(['onboarding', 'refresher']).optional() }),
  output: z.object({
    modules: z.array(z.object({
      trainingModuleId: uuid, standardVersionId: uuid, versionLabel: z.string(), standardTitle: z.string(), kind: z.string(), title: z.string(), status: z.string(),
      lessons: z.unknown(), knowledgeCheck: z.unknown(), estimateMinSeconds: z.number().int(), estimateMaxSeconds: z.number().int(), capSeconds: z.number().int(),
      isRequired: z.boolean(), publishedAt: instant.nullable(),
    })),
  }),
});

// ------------------------------------------------------------------------------------------------------------------
// Workflow, engagements, listings, notices
// ------------------------------------------------------------------------------------------------------------------
export const GetWorkflow = queryDescriptor({
  name: 'labs.GetWorkflow',
  input: z.object({ projectId: uuid }),
  output: z.object({
    workflowId: uuid, isPlatformDefault: z.boolean(), designerEnabled: z.boolean(),
    versions: z.array(z.object({ workflowVersionId: uuid, versionNo: z.number().int(), status: z.string(), graph: z.unknown(), sampleRateBps: z.number().int(), reworkCapRounds: z.number().int(), dualAuthoringBps: z.number().int(), blindFirst: z.boolean(), isValid: z.boolean(), validationErrors: z.unknown(), changeNote: z.string().nullable(), activatedAt: instant.nullable() })),
  }),
});

/**
 * `EngagementRequirements` v1 as 13 stores it (13 §2.2 `labs.engagements.requirements`), typed here instead of an
 * untyped record so 12 and 14 read the requirement bar without re-parsing jsonb. Every member has a default: a row
 * written before a member existed must not turn a read into a dependency outage.
 *
 * `credentials` carries the lab's own words (`requirement`), not a credential-type id from 11's taxonomy, and
 * `languages` carries codes with no proficiency. A consumer that gates on a typed credential or a language level
 * therefore cannot be served from here yet — that needs `EngagementRequirements` v2 and a migration, and guessing
 * an id would gate the wrong people.
 */
const engagementRequirements = z.object({
  fieldIds: z.array(uuid).default([]),
  credentials: z.array(z.object({ fieldId: uuid, requirement: z.string() })).default([]),
  minYearsInPractice: z.number().int().nullable().default(null),
  currentPracticeRequired: z.boolean().default(false),
  languages: z.array(z.string()).default([]),
});

const terms = z.object({
  engagementId: uuid, labOrgId: uuid, projectId: uuid, title: z.string(), summary: z.string(), status: z.string(), briefTypeCodes: z.array(z.string()),
  requirements: engagementRequirements, requirementsSchemaVersion: z.number().int(),
  /**
   * The field this engagement is priced and paneled on, and its sub-fields: `requirements.fieldIds` head and tail.
   * `DefineEngagement` resolves the rate card with `fieldIds[0]` (13 §4.8 item 1), so the head is the field of
   * record — a different answer here would panel against a field the terms were not priced for. Null only when the
   * requirements carry no field at all, which `DefineEngagement` does not allow.
   */
  fieldId: uuid.nullable(), subFieldIds: z.array(uuid),
  /**
   * The project's tier, copied from the signed SOW (13 §4.6 step 5). 14 gates restricted work on it, so an unknown
   * tier is `null` and never an empty string: a consumer must fail rather than read "not restricted" into a gap.
   */
  securityTier: z.string().nullable(),
  /** The project's delivery lead (`labs.projects.delivery_lead_staff_user_id`); null before one is assigned. */
  engagementLeadStaffId: uuid.nullable(),
  /** The Standard version in force for this engagement; null until the Standard has a live version. */
  standardVersionId: uuid.nullable(),
  rateMinor: minor, rateUnit: z.string(), currency: z.string(), rateCardId: uuid, rateMethodVersionId: uuid, hoursPerWeekMin: z.number().int(), hoursPerWeekMax: z.number().int(),
  expectedLengthDays: z.number().int(), expectedStartOn: date, expectedEndOn: date, timeZone, noticeDays: z.number().int(), monitoringPolicy: z.string(),
  proctoringScope: z.string().nullable(), sectorLabel: z.string(), clientName: z.string().nullable(), clientNameDisclosure: z.enum(['withheld', 'after_contract', 'permitted']),
  eligibleCountryCodes: z.array(z.string()), workAuthorisationRequired: z.boolean(), visaSponsorshipOffered: z.boolean(), isProtected: z.boolean(), protectedCategories: z.array(z.string()),
  protectedPremiumBps: z.number().int().nullable(), paysLessThanPredecessor: z.boolean(), predecessorEngagementId: uuid.nullable(), windDownBilling: z.string(),
  standard: z.object({ standardId: uuid, title: z.string(), liveVersionLabel: z.string().nullable() }), reviewSampleRateBps: z.number().int().nullable(),
  /**
   * The engagement's real cap on places, for the system and for anyone entitled to it: 14's offer composer caps
   * offers with it (I-7), so a default in either direction is wrong — "unlimited" over-offers beyond what can be
   * honoured, and zero sends nothing. D-70 lets a lab decline to *print* the number on its public listing, which is
   * a display choice and not a secret from the system enforcing the cap: `app_system`, the tenant, staff and a
   * practitioner already on the engagement read the real count, and a caller reading only because the listing is
   * live or closed sees what the listing shows. `placesCountWithheldFromListing` tells the two nulls apart — the
   * lab stated no cap (an offer must refuse) versus the lab withheld it from the listing (it must not).
   */
  placesCount: z.number().int().nullable(),
  placesCountWithheldFromListing: z.boolean(),
  closesOn: date.nullable(), openedAt: instant.nullable(), closedAt: instant.nullable(), lockVersion: z.number().int(),
  listing: z.object({ listingId: uuid, slug: z.string(), status: z.string(), lockVersion: z.number().int() }).nullable(),
});

export const GetEngagementTerms = queryDescriptor({ name: 'labs.GetEngagementTerms', input: z.object({ engagementId: uuid }), output: terms });

/**
 * The apply gate of a *public* engagement, by engagement id, for a caller with no account (E-01, M-05).
 *
 * **Why this exists and `GetEngagementTerms` cannot serve it.** 13 §5.2 gives the terms to "engaged practitioners
 * (offer or placement), lab `projects:read`, staff, 14, 12 and 19 (system)" on pages E-17, E-23, A-08, L-07 and
 * L-04, and 13 §8 dashes anonymous out of that row while ticking it for `ListEngagementListings` and
 * `GetEngagementListing`. The schema says the same thing twice over: the `terms` shape above requires `labOrgId`,
 * `projectId`, `rateCardId` and `rateMethodVersionId`, and the `anon` role is granted *no* select on any of those
 * four columns — `supabase/migrations/20261008410200_labs_create_engagements.sql:437` ("anon reads listing facts
 * only (column grant; never lab_org_id, project or rate-card refs); the public read model is
 * labs.public_engagement_facts"). So an anonymous read of the terms cannot be authorised *or* answered: widening
 * the guard only moves the refusal from `LABS.UNAUTHENTICATED` to `permission denied for table engagements`.
 *
 * E-01's audience is "New practitioner (no account), or a signed-out returning practitioner"
 * (`design_research/blueprint/03_practitioner_app_E01-E28.md`, E-01 "Audience"), and 12 §5.1 gives
 * `vetting.StartApplicationIntent` — an anonymous command — the single precondition "Target open". That fact is a
 * listing fact, so it is served here from `labs.public_engagement_facts`: the same rows, with the same
 * `listing_status in ('live','closed')` barrier, that M-04 and M-05 already publish to anyone. Nothing is
 * disclosed that a listing card does not already carry, and the tenant, project, rate-card and panel facts stay
 * where 13 §5.2 put them.
 *
 * `null` means "no public listing for this engagement id": the engagement may exist, but it is not one an
 * anonymous visitor may apply to. The two statuses are both answered because they close a target for different
 * reasons — the lab closed the engagement, or the listing came down — and 12 must not read one as the other.
 */
export const GetPublicEngagementFacts = queryDescriptor({
  name: 'labs.GetPublicEngagementFacts',
  input: z.object({ engagementId: uuid }),
  output: z.object({
    facts: z
      .object({
        engagementId: uuid,
        /** The listing's own state: `live` is applyable, `closed` is readable but shut (D-70 redirect window). */
        listingStatus: z.enum(['live', 'closed']),
        /** `labs.engagements.status` — in the anon column grant, and the fact 12 §5.1 gates "Target open" on. */
        engagementStatus: z.string(),
        title: z.string(),
        closesOn: date.nullable(),
        closedAt: instant.nullable(),
        workAuthorisationRequired: z.boolean(),
      })
      .nullable(),
  }),
});

const listingCard = z.object({
  engagementId: uuid, slug: z.string(), listingStatus: z.string(), title: z.string(), summary: z.string(), briefTypeCodes: z.array(z.string()), rateMinor: minor, rateUnit: z.string(),
  currency: z.string(), hoursPerWeekMin: z.number().int(), hoursPerWeekMax: z.number().int(), expectedLengthDays: z.number().int(), noticeDays: z.number().int(),
  monitoringPolicy: z.string(), proctoringScope: z.string().nullable(), sectorLabel: z.string(), clientName: z.string().nullable(), eligibleCountryCodes: z.array(z.string()),
  isProtected: z.boolean(), placesCount: z.number().int().nullable(), closesOn: date.nullable(), publishedAt: instant.nullable(), closedAt: instant.nullable(),
  isNew: z.boolean(), closingSoon: z.boolean(), variant: z.enum(['open', 'limited', 'closing_soon', 'closed', 'paused_by_client']),
});

export const ListEngagementListings = queryDescriptor({
  name: 'labs.ListEngagementListings',
  input: z.object({ includeClosed: z.boolean().default(false), briefType: z.string().optional(), country: z.string().optional(), q: z.string().max(200).optional(), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ listings: z.array(listingCard) }),
});

export const GetEngagementListing = queryDescriptor({
  name: 'labs.GetEngagementListing',
  input: z.object({ slug: z.string().min(1).max(120) }),
  output: z.object({ listing: listingCard.extend({ description: z.record(z.string(), z.string()), contractSummary: z.unknown(), isIndexable: z.boolean(), expectedStartOn: date, expectedEndOn: date, workAuthorisationRequired: z.boolean(), visaSponsorshipOffered: z.boolean(), protectedCategories: z.array(z.string()) }), similar: z.array(listingCard) }),
});

export const ListEngagementNotices = queryDescriptor({
  name: 'labs.ListEngagementNotices',
  input: z.object({ engagementId: uuid }),
  output: z.object({
    audience: z.enum(['practitioner', 'lab', 'staff']),
    notices: z.array(z.object({
      noticeId: uuid, noticeType: z.string(), title: z.string(), whatChanges: z.string(), why: z.string(), options: z.unknown(), effectiveAt: instant, noticeGivenDays: z.number().int(),
      requiresAcknowledgement: z.boolean(), previousRateMinor: minor.nullable(), newRateMinor: minor.nullable(), previousEndOn: date.nullable(), newEndOn: date.nullable(),
      authorRoleLabel: z.string(), issuedAt: instant, status: z.string(), withdrawnAt: instant.nullable(), withdrawalReason: z.string().nullable(), standardReleaseId: uuid.nullable(),
      acknowledgedAt: instant.nullable(), acknowledgementCount: nullableCount, recipientCount: nullableCount,
    })),
    endingNotices: z.array(z.record(z.string(), z.unknown())),
  }),
});

// ------------------------------------------------------------------------------------------------------------------
// Staff: projects, leads, control room, demand
// ------------------------------------------------------------------------------------------------------------------
export const ListProjects = queryDescriptor({
  name: 'labs.ListProjects',
  input: z.object({ phase: phase.optional(), limit: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ projects: z.array(projectSummary.extend({ clientName: z.string().nullable(), sectorLabel: z.string(), engagementsOpen: z.number().int(), standardsInGrace: z.number().int(), scopeStatus: z.string().nullable(), deliveryLeadAssigned: z.boolean() })) }),
});

export const ListLeads = queryDescriptor({
  name: 'labs.ListLeads',
  input: z.object({ statuses: z.array(z.enum(['new', 'contacted', 'qualified', 'converted', 'disqualified', 'duplicate'])).default(['new', 'contacted', 'qualified']), limit: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ leads: z.array(z.object({ leadId: uuid, ref: z.string(), organisationName: z.string(), organisationType: z.string(), emailDomain: z.string(), needs: z.array(z.string()), status: z.string(), submittedAt: instant, bookingAttached: z.boolean(), replyDueAt: instant.nullable(), clockStatus: z.string().nullable() })) }),
});

export const GetLead = queryDescriptor({
  name: 'labs.GetLead',
  input: z.object({ leadId: uuid }),
  output: z.object({ leadId: uuid, ref: z.string(), workEmail: z.string(), fullName: z.string(), roleTitle: z.string().nullable(), organisationName: z.string(), organisationType: z.string(), needs: z.array(z.string()), fieldIds: z.array(uuid), timeline: z.string().nullable(), securityNeed: z.string().nullable(), notes: z.string().nullable(), status: z.string(), disqualifiedReason: z.string().nullable(), bookingRef: z.string().nullable(), convertedLabOrgId: uuid.nullable(), submittedAt: instant }),
});

export const GetControlRoom = queryDescriptor({
  name: 'labs.GetControlRoom',
  input: z.object({ projectId: uuid }),
  output: z.object({
    project: projectSummary.extend({ clientName: z.string(), sectorLabel: z.string(), timeZone, lockVersion: z.number().int() }),
    scope: z.object({ scopeId: uuid, status: z.string(), completionBps: z.number().int(), submittedAt: instant.nullable() }).nullable(),
    sows: z.array(z.object({ sowId: uuid, kind: z.string(), status: z.string(), versions: z.array(z.object({ sowVersionId: uuid, versionNo: z.number().int(), status: z.string(), windDownEstimateMinor: minor.nullable(), contentSha256: z.string().nullable(), pdfAvailable: z.boolean(), signatures: z.number().int() })) })),
    engagements: z.array(engagementChip.extend({ listingStatus: z.string().nullable(), listingSlug: z.string().nullable(), lockVersion: z.number().int(), noticeCount: z.number().int() })),
    obligations: z.array(z.object({ at: instant, lane: z.enum(['practitioner', 'client']), kind: z.string(), label: z.string() })),
    invoices: z.array(z.object({ invoiceId: uuid, invoiceNumber: z.string().nullable(), kind: z.string(), status: z.string(), totalMinor: minor, currency: z.string(), dueOn: date.nullable() })),
    unbilledUsage: z.number().int(),
    workflowVersionLabel: z.string().nullable(),
  }),
});

/**
 * One ISO week of demand on one field (13 §5.2; 14 §4.2 `wfi-1.0`, S(w) and P(w), and `staffing.demand_forecasts`).
 *
 * `signedSowSeconds` is what the lab has signed for: places × hours per week, summed over the field's engagements
 * running that week. `pipelineWeightedSeconds` is Σ probability × hours and stays 0 while the probability weights
 * are an open decision (D-38); the real unweighted hours of unsigned SOWs are in `pipelineSeconds`, so a consumer
 * can weight them itself the moment the weights exist. `engagementsWithUnknownPlaces` counts engagements whose
 * places are withheld (D-70 "Limited intake"): their hours are unknown, never counted as zero, so a partial figure
 * reads as the floor it is.
 */
const demandWeek = z.object({
  fieldId: uuid,
  weekOn: date,
  signedSowSeconds: z.number().int().nonnegative(),
  pipelineWeightedSeconds: z.number().int().nonnegative(),
  pipelineSeconds: z.number().int().nonnegative(),
  engagementsCounted: z.number().int().nonnegative(),
  engagementsWithUnknownPlaces: z.number().int().nonnegative(),
});

/**
 * Signed and pipeline demand per field and ISO week, for 14's capacity forecast (`35` R-070). No practitioner data.
 *
 * `pipelineWeighting` says whether P(w) can be trusted: `weights_not_decided` means every `pipelineWeightedSeconds`
 * is 0 for want of D-38's weights, not because there is no pipeline. An empty `rows` means no project has an
 * engagement running in the window — a real absence of demand, which 14 is specified to treat as "no forecast"
 * (X9), not as an outage.
 */
export const ListDemandSchedule = queryDescriptor({
  name: 'labs.ListDemandSchedule',
  input: z.object({ weeks: z.number().int().min(1).max(26).default(8) }),
  output: z.object({
    pipelineWeighting: z.enum(['available', 'weights_not_decided']),
    rows: z.array(z.object({
      projectId: uuid,
      labOrgId: uuid,
      sowStatus: z.string(),
      signed: z.boolean(),
      plannedStartOn: date.nullable(),
      plannedEndOn: date.nullable(),
      schedule: z.array(demandWeek),
    })),
  }),
});

// ------------------------------------------------------------------------------------------------------------------
// Billing
// ------------------------------------------------------------------------------------------------------------------
const invoiceRow = z.object({ invoiceId: uuid, invoiceNumber: z.string().nullable(), kind: z.string(), status: z.string(), periodStartOn: date, periodEndOn: date, currency: z.string(), subtotalMinor: minor, taxMinor: minor, totalMinor: minor, amountPaidMinor: minor, issuedAt: instant.nullable(), dueOn: date.nullable(), paidAt: instant.nullable(), hostedInvoiceUrl: z.string().nullable(), pdfAvailable: z.boolean(), correctsInvoiceId: uuid.nullable() });

export const ListInvoices = queryDescriptor({ name: 'labs.ListInvoices', input: z.object({ labOrgId: uuid.optional() }), output: z.object({ invoices: z.array(invoiceRow) }) });

export const GetInvoice = queryDescriptor({
  name: 'labs.GetInvoice',
  input: z.object({ invoiceId: uuid }),
  output: z.object({
    invoice: invoiceRow,
    lines: z.array(z.object({ lineId: uuid, projectId: uuid, projectName: z.string(), lineType: z.string(), description: z.string(), quantity: minor, quantityUnit: z.string(), unitPriceMinor: minor, amountMinor: minor, isZeroCost: z.boolean(), practitionerCountBand: z.string().nullable(), sowClauseKey: z.string().nullable() })),
    payments: z.array(z.object({ amountMinor: minor, method: z.string(), receivedAt: instant })),
    billingEntityName: z.string(),
  }),
});

export const GetBillingSummary = queryDescriptor({
  name: 'labs.GetBillingSummary',
  input: z.object({ labOrgId: uuid.optional() }),
  output: z.object({
    currency: z.string().nullable(),
    thisMonthMinor: minor,
    committedMinor: minor,
    invoicedMinor: minor,
    remainingMinor: minor.nullable(),
    overdueCount: z.number().int(),
    byProjectMonth: z.array(z.object({ projectId: uuid, projectName: z.string(), month: z.string(), amountMinor: minor })),
    account: z.object({ billingAccountId: uuid, billingEntityName: z.string(), billingAddress: z.record(z.string(), z.unknown()), billingContactEmails: z.array(z.string()), taxIdLast4: z.string().nullable(), paymentTermsDays: z.number().int(), defaultCurrency: z.string(), paymentMethodSummary: z.string().nullable(), lockVersion: z.number().int() }).nullable(),
    projects: z.array(z.object({ projectId: uuid, name: z.string(), poNumber: z.string().nullable(), lockVersion: z.number().int() })),
  }),
});

// ------------------------------------------------------------------------------------------------------------------
// System
// ------------------------------------------------------------------------------------------------------------------
/**
 * `GetLabOrgSetup` (10 system only, `35` R-070): what the first-admin invite needs about a new tenant (S-01).
 *
 * `orgName` is the lab org's own name — the one it is called in the portal, not `legalName`, which belongs on a
 * contract, and not the first admin's name, which is a person. It is what the invitation names, so a new lab is not
 * invited to "your organisation" by a platform that appears not to know who they are.
 */
export const GetLabOrgSetup = queryDescriptor({
  name: 'labs.GetLabOrgSetup',
  input: z.object({ labOrgId: uuid }),
  output: z.object({
    labOrgId: uuid,
    orgName: z.string(),
    legalName: z.string().nullable(),
    dataRegion: z.string(),
    defaultSecurityTier: z.string(),
    status: z.string(),
    firstAdmin: z.object({ email: z.string(), name: z.string() }).nullable(),
  }),
});

export const ExportPractitionerData = queryDescriptor({
  name: 'labs.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ part: z.literal('labs'), acknowledgements: z.array(z.object({ noticeType: z.string(), listingTitle: z.string(), sectorLabel: z.string(), effectiveAt: instant, acknowledgedAt: instant })) }),
});
