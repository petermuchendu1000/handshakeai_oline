/**
 * Typed query descriptors for module 11 (33 §2.4 step 1; 11 §5.2), hand-written beside the generated names. Other
 * modules and the web app call profile queries through these; module 11 registers the implementations
 * (`modules/profile/src/queries/`). Lab-facing shapes never carry `practitioner_id`, names, country or contact data
 * (PRF-6, X10); the private minimum rate appears only in the owner's and matching's shapes (PRF-13).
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

export const CREDENTIAL_STATUS_VALUES = ['submitted', 'checking', 'needs_attention', 'verified', 'unverifiable', 'expired', 'withdrawn'] as const;
export const VERIFICATION_METHOD_VALUES = ['registry_api', 'registry_manual', 'issuer_email', 'document_review'] as const;
export const VERIFICATION_RESULT_VALUES = ['pending', 'verified', 'verified_with_note', 'needs_attention', 'unverifiable', 'expired', 'forgery_referred', 'registry_unavailable'] as const;
export const IDV_STATUS_VALUES = ['started', 'processing', 'in_review', 'passed', 'failed', 'abandoned', 'referred'] as const;
export const CV_STATUS_VALUES = ['uploaded', 'scanning', 'parsing', 'parsed', 'parse_failed', 'rejected', 'confirmed', 'superseded', 'deleted'] as const;

const fieldView = z.object({ id: uuid, parentId: uuid.nullable(), slug: z.string(), label: z.string(), synonyms: z.array(z.string()), depth: z.number().int(), status: z.enum(['active', 'retired']) });
const credentialTypeView = z.object({ id: uuid, code: z.string(), label: z.string(), category: z.string(), hasExpiry: z.boolean(), requiresNumber: z.boolean(), defaultFieldIds: z.array(uuid), countsForCredVer: z.boolean(), status: z.enum(['active', 'retired']) });

/** `GetTaxonomy` (public): current published fields, credential types and practice settings with the version. */
export const GetTaxonomy = queryDescriptor({
  name: 'profile.GetTaxonomy',
  input: z.object({}),
  output: z.object({ versionNo: z.number().int().nullable(), publishedAt: instant.nullable(), fields: z.array(fieldView), credentialTypes: z.array(credentialTypeView), practiceSettings: z.array(z.object({ code: z.string(), label: z.string() })) }),
});

const coverageView = z.object({
  coverageId: uuid,
  credentialTypeId: uuid,
  credentialTypeLabel: z.string(),
  jurisdictionCode: z.string(),
  method: z.enum(VERIFICATION_METHOD_VALUES),
  registryId: uuid.nullable(),
  registryName: z.string().nullable(),
  registryStatus: z.enum(['active', 'degraded', 'down', 'retired']).nullable(),
  expectedTurnaroundHours: z.number().int().nullable(),
  isDefault: z.boolean(),
});

/** `GetRegistryCoverage` (public, staff): registries per country and credential type, with method and turnaround. */
export const GetRegistryCoverage = queryDescriptor({
  name: 'profile.GetRegistryCoverage',
  input: z.object({ credentialTypeId: uuid.optional(), jurisdictionCode: z.string().optional() }),
  output: z.object({
    coverage: z.array(coverageView),
    registries: z.array(z.object({ registryId: uuid, name: z.string(), jurisdictionCode: z.string(), kind: z.string(), adapterKey: z.string().nullable(), status: z.string(), statusChangedAt: instant, requiresPaidContract: z.boolean(), lookupUrl: z.string().nullable() })),
  }),
});

const entrySource = z.enum(['cv_parse', 'manual']);

/** `GetProfile` (owner; staff masked): identity, CV state, entries, fields, languages, links, confirmation dates. */
export const GetProfile = queryDescriptor({
  name: 'profile.GetProfile',
  input: z.object({ practitionerId: uuid.optional() }),
  output: z.object({
    practitionerId: uuid,
    handle: z.string().nullable(),
    status: z.enum(['active', 'closed']),
    professionalName: z.string().nullable(),
    declaresNoLinkedin: z.boolean(),
    profileConfirmedAt: instant.nullable(),
    profileReconfirmedAt: instant.nullable(),
    lastUpdatedAt: instant.nullable(),
    lockVersion: z.number().int(),
    /** Owner only (staff see `masked`). */
    identity: z
      .object({ preferredName: z.string().nullable(), pronouns: z.string().nullable(), legalName: z.string().nullable(), legalNameLocked: z.boolean(), pendingLegalName: z.string().nullable(), countryOfResidence: z.string().nullable() })
      .nullable(),
    masked: z.object({ initials: z.string().nullable(), countryOfResidence: z.string().nullable(), legalNameLocked: z.boolean() }).nullable(),
    cv: z
      .object({
        cvDocumentId: uuid,
        status: z.enum(CV_STATUS_VALUES),
        failureCode: z.string().nullable(),
        mimeType: z.string(),
        sizeBytes: z.number().int(),
        parserVersion: z.string().nullable(),
        uploadedAt: instant,
        parsedAt: instant.nullable(),
        retryable: z.boolean(),
        headline: z.object({ role: z.string(), organisation: z.string().nullable(), confidenceBps: z.number().int() }).nullable(),
        suggestedFieldIds: z.array(uuid),
        unmatchedFieldLabels: z.array(z.string()),
      })
      .nullable(),
    lowConfidenceBps: z.number().int().nullable(),
    experience: z.array(z.object({ id: uuid, source: entrySource, confidenceBps: z.number().int().nullable(), role: z.string(), organisation: z.string(), startOn: date, endOn: date.nullable(), isCurrent: z.boolean(), description: z.string().nullable(), confirmed: z.boolean() })),
    education: z.array(z.object({ id: uuid, source: entrySource, confidenceBps: z.number().int().nullable(), degree: z.string(), institution: z.string(), fieldId: uuid.nullable(), completedYear: z.number().int().nullable(), confirmed: z.boolean() })),
    fields: z.array(z.object({ fieldId: uuid, label: z.string(), isPrimary: z.boolean(), yearsInPractice: z.number().int().nullable(), yearsSource: z.enum(['declared', 'computed']), isCurrentPractice: z.boolean(), practiceSettingCode: z.string().nullable() })),
    languages: z.array(z.object({ code: z.string(), level: z.string(), source: entrySource, confirmed: z.boolean() })),
    links: z.array(z.object({ id: uuid, kind: z.string(), url: z.string(), visibility: z.enum(['private', 'referees_and_staff', 'record']) })),
    pseudonyms: z.array(z.object({ audienceType: z.string(), code: z.string(), retired: z.boolean() })),
  }),
});

const trackStep = z.object({ step: z.enum(['submitted', 'checked', 'result']), at: instant.nullable(), method: z.enum(VERIFICATION_METHOD_VALUES).nullable(), result: z.enum(VERIFICATION_RESULT_VALUES).nullable() });

export const credentialStatusView = z.object({
  credentialId: uuid,
  credentialTypeId: uuid,
  typeLabel: z.string(),
  category: z.string(),
  fieldId: uuid.nullable(),
  jurisdictionCode: z.string().nullable(),
  issuerName: z.string(),
  numberLast4: z.string().nullable(),
  issuedOn: date.nullable(),
  expiresOn: date.nullable(),
  status: z.enum(CREDENTIAL_STATUS_VALUES),
  attentionCode: z.string().nullable(),
  attentionDetail: z.string().nullable(),
  method: z.enum(VERIFICATION_METHOD_VALUES).nullable(),
  registryName: z.string().nullable(),
  registryUnavailableSince: instant.nullable(),
  evidenceGrade: z.enum(['primary', 'secondary']).nullable(),
  verifiedAt: instant.nullable(),
  expectedBy: instant.nullable(),
  updatedAt: instant,
  lockVersion: z.number().int(),
  track: z.array(trackStep),
});

/** `GetVerificationStatus` (owner; 12; staff): credentials, identity, work authorisation and background checks. */
export const GetVerificationStatus = queryDescriptor({
  name: 'profile.GetVerificationStatus',
  input: z.object({ practitionerId: uuid.optional() }),
  output: z.object({
    credentials: z.array(credentialStatusView),
    identity: z.object({
      status: z.enum(['not_started', ...IDV_STATUS_VALUES]),
      identityVerificationId: uuid.nullable(),
      method: z.enum(['provider', 'manual_review']).nullable(),
      attemptNo: z.number().int(),
      maxAttempts: z.number().int().nullable(),
      failureCode: z.string().nullable(),
      handoffState: z.string().nullable(),
      passedAt: instant.nullable(),
      documentCountry: z.string().nullable(),
      vendorDataDeleteOn: date.nullable(),
      manualReview: z.object({ identityVerificationId: uuid, reason: z.string(), dueAt: instant.nullable(), requestedCheckCode: z.string().nullable() }).nullable(),
    }),
    workAuthorisation: z.object({ status: z.enum(['not_started', 'current']), versionNo: z.number().int().nullable(), residenceCountry: z.string().nullable(), taxResidenceCountry: z.string().nullable(), eligibilityStatus: z.enum(['eligible', 'not_yet', 'not_possible']).nullable(), declaredAt: instant.nullable() }),
    backgroundChecks: z.array(z.object({ backgroundCheckId: uuid, engagementId: uuid, status: z.string(), consentedAt: instant.nullable(), resultReceivedAt: instant.nullable(), validUntil: date.nullable() })),
  }),
});

/**
 * `availability` is here because 12 plans an `availability` checklist step as `required` (the onboarding
 * stepper is "Profile · Credentials · Availability", `design_research/blueprint/03_practitioner_app_E01-E28.md:157`;
 * 12 §3.1 lists the kind) and 11 owns the fact. Without it nothing could ever mark that step done, so no
 * application could reach `under_review` and the whole C8 human decision path was unreachable.
 * `GetReusableSteps` is the home rather than opening `GetAvailability` to 12 because 11 §5.2 describes this
 * query as "reuse facts per step kind (12, 14 sync)" — one fact per step, not the availability aggregate
 * (which carries the private minimum rate, PRF-13, and is published to the owner, the system and 14 only).
 */
const stepKind = z.enum(['profile', 'credentials', 'identity', 'work_authorisation', 'availability', 'background_check']);

/** `GetReusableSteps` (12, 14 sync): reuse facts per step kind (E-05 "Done for a previous application on 12 Sep"). */
export const GetReusableSteps = queryDescriptor({
  name: 'profile.GetReusableSteps',
  input: z.object({ practitionerId: uuid, engagementId: uuid.nullable().default(null) }),
  output: z.array(z.object({ kind: stepKind, status: z.enum(['not_started', 'in_progress', 'done', 'attention', 'with_a_person']), doneAt: instant.nullable(), reusableUntil: instant.nullable(), blockingReason: z.string().nullable() })),
});

export const credentialRequirement = z.object({ key: z.string(), credentialTypeIds: z.array(uuid).min(1), fieldIds: z.array(uuid).default([]), jurisdictionCodes: z.array(z.string()).default([]), mustBeVerified: z.boolean().default(false) });

/** `EvaluateCredentialRequirements` (12, 14, E-03): requirement list → met / unmet with the matching credential. */
export const EvaluateCredentialRequirements = queryDescriptor({
  name: 'profile.EvaluateCredentialRequirements',
  input: z.object({ practitionerId: uuid.optional(), requirements: z.array(credentialRequirement).max(20) }),
  output: z.array(z.object({ key: z.string(), met: z.boolean(), credentialId: uuid.nullable(), credentialStatus: z.enum(CREDENTIAL_STATUS_VALUES).nullable() })),
});

/** `ListCredentialQueue` (staff `credentials:read`, field-scoped): the A-04 queue. */
export const ListCredentialQueue = queryDescriptor({
  name: 'profile.ListCredentialQueue',
  input: z.object({ status: z.array(z.enum(CREDENTIAL_STATUS_VALUES)).default(['submitted', 'checking', 'needs_attention']), method: z.enum(VERIFICATION_METHOD_VALUES).nullable().default(null), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({ credentialId: uuid, typeLabel: z.string(), category: z.string(), issuerName: z.string(), jurisdictionCode: z.string().nullable(), status: z.enum(CREDENTIAL_STATUS_VALUES), method: z.enum(VERIFICATION_METHOD_VALUES).nullable(), submittedAt: instant, slaDueAt: instant.nullable(), pendingReferral: z.boolean(), registryUnavailable: z.boolean(), subjectRef: z.string() })),
});

/** `GetCredentialCase` (staff): claim, registry results with match text, history, SLA clock; documents masked. */
export const GetCredentialCase = queryDescriptor({
  name: 'profile.GetCredentialCase',
  input: z.object({ credentialId: uuid }),
  output: z.object({
    credential: credentialStatusView,
    practitionerId: uuid,
    subjectRef: z.string(),
    nameOnCredential: z.string().nullable(),
    practitionerNote: z.string().nullable(),
    hasDocument: z.boolean(),
    pendingReferral: z.object({ proposedBy: uuid, proposedAt: instant }).nullable(),
    history: z.array(z.object({ verificationId: uuid, attemptKind: z.string(), method: z.enum(VERIFICATION_METHOD_VALUES), result: z.enum(VERIFICATION_RESULT_VALUES), evidenceGrade: z.string().nullable(), registryName: z.string().nullable(), registryCheckedAt: instant.nullable(), matchSummary: z.record(z.string(), z.unknown()).nullable(), decidedByKind: z.enum(['system', 'staff']), decisionRecordId: uuid.nullable(), recordedAt: instant })),
    slaDueAt: instant.nullable(),
  }),
});

/** `ListIdentityReviews` (staff `identity_checks:read`): manual reviews with attempts, failure codes, due dates. */
export const ListIdentityReviews = queryDescriptor({
  name: 'profile.ListIdentityReviews',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({ identityVerificationId: uuid, practitionerId: uuid, subjectRef: z.string(), reason: z.string(), dueAt: instant.nullable(), requestedCheckCode: z.string().nullable(), attempts: z.number().int(), failureCodes: z.array(z.string()), createdAt: instant })),
});

/** `ListTaxonomySuggestions` (staff `taxonomy:configure`): open "Describe your field" suggestions (A-04 coverage tab). */
export const ListTaxonomySuggestions = queryDescriptor({
  name: 'profile.ListTaxonomySuggestions',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({ suggestionId: uuid, kind: z.string(), text: z.string(), createdAt: instant })),
});

/** `GetAvailability` (owner; 14 matching as system): the minimum rate only for the owner and matching (PRF-13). */
export const GetAvailability = queryDescriptor({
  name: 'profile.GetAvailability',
  input: z.object({ practitionerId: uuid.optional() }),
  output: z.object({
    hoursBand: z.enum(['under_10', '10_20', '20_30', '30_plus']).nullable(),
    timeZone,
    startOn: date.nullable(),
    workingWindowsMask: z.number().int().nullable(),
    preferredEngagementTypes: z.array(z.string()),
    minRate: z.object({ amountMinor: z.string(), currency: z.string() }).nullable(),
    lookingPausedUntil: instant.nullable(),
    lookingPausedReason: z.string().nullable(),
    isLooking: z.boolean(),
    lockVersion: z.number().int(),
  }),
});

/** `GetPseudonyms` (13–16, 21 sync, system): `practitioner_id → code` for one audience scope. */
export const GetPseudonyms = queryDescriptor({
  name: 'profile.GetPseudonyms',
  input: z.object({ audienceType: z.enum(['lab_org', 'referee_network']), scopeId: uuid.nullable(), practitionerIds: z.array(uuid).max(1000) }),
  output: z.array(z.object({ practitionerId: uuid, code: z.string() })),
});

/** `GetPseudonymousProfile` (v1, lab `network:read`): no names, country or contact; suppressed below n = 5. */
export const GetPseudonymousProfile = queryDescriptor({
  name: 'profile.GetPseudonymousProfile',
  input: z.object({ labOrgId: uuid, code: z.string().regex(/^P-[0-9A-HJKMNP-TV-Z]{4,8}$/) }),
  output: z
    .object({
      code: z.string(),
      fields: z.array(z.object({ label: z.string(), yearsBand: z.enum(['0_4', '5_9', '10_19', '20_plus']).nullable() })),
      languages: z.array(z.string()),
      verifiedCredentials: z.array(z.object({ typeLabel: z.string(), category: z.string(), method: z.string(), verifiedOn: date.nullable(), status: z.string() })),
    })
    .nullable(),
});

export const poolCriteria = z.object({
  fieldIds: z.array(uuid).default([]),
  credentialTypeIds: z.array(uuid).default([]),
  languageCodes: z.array(z.string()).default([]),
  hoursBands: z.array(z.enum(['under_10', '10_20', '20_30', '30_plus'])).default([]),
  identityVerified: z.boolean().default(false),
  lookingOnly: z.boolean().default(false),
});

/** `CountVerifiedPool` (lab `projects:read`, staff, 13, 14, 20): `suppressSmallN(n, 5)` for lab callers (PRF-7). */
export const CountVerifiedPool = queryDescriptor({
  name: 'profile.CountVerifiedPool',
  input: z.object({ criteria: poolCriteria, labOrgId: uuid.nullable().default(null) }),
  output: z.object({ matching: z.number().int().nullable(), active30d: z.number().int().nullable(), available: z.number().int().nullable(), suppressed: z.boolean(), kThreshold: z.number().int().nullable() }),
});

/** `GetIdentitySummary` (12, 17 sync, system): legal name presence, residence, tax residence, IDV status. */
export const GetIdentitySummary = queryDescriptor({
  name: 'profile.GetIdentitySummary',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ hasLegalName: z.boolean(), legalNameLocked: z.boolean(), residenceCountry: z.string().nullable(), taxResidenceCountry: z.string().nullable(), identityStatus: z.enum(['not_started', ...IDV_STATUS_VALUES]), eligibilityStatus: z.enum(['eligible', 'not_yet', 'not_possible']).nullable() }),
});

/** `ListRecordCredentials` (19 sync, owner): verified (and once-verified, expired) credentials only (C11, R-068). */
export const ListRecordCredentials = queryDescriptor({
  name: 'profile.ListRecordCredentials',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ credentialId: uuid, typeLabel: z.string(), category: z.string(), fieldId: uuid.nullable(), method: z.enum(VERIFICATION_METHOD_VALUES), evidenceGrade: z.enum(['primary', 'secondary']), verifiedOn: date, status: z.enum(['verified', 'expired']), activeUntil: date.nullable() })),
});

/**
 * `GetRecordHolder` (19 sync; 35 R-070): the Record holder's user id and the name the Practice Record masthead and
 * the signed verify payload may carry. `verifiedName` is the D-69 professional name when the holder set one; the
 * legal name is returned only to the holder themself (`profile.practitioner_identities` RLS admits no other reader —
 * permitted staff use the audited `RevealPii` path, never this query). When no name may be shown, `verifiedName` is
 * null and the caller renders `recordRef` (the `prc_…` Record reference) instead, so a lab or an unpermitted staff
 * reader never learns a name (PRF-6, C15, X10).
 */
export const GetRecordHolder = queryDescriptor({
  name: 'profile.GetRecordHolder',
  input: z.object({ practitionerIds: z.array(uuid).min(1).max(200) }),
  output: z.array(z.object({ practitionerId: uuid, userId: uuid, verifiedName: z.string().nullable(), recordRef: z.string() })),
});

/** `GetCohortAttributes` (16 sync, system only): field, sub-field, region group, practice setting; never the country. */
export const GetCohortAttributes = queryDescriptor({
  name: 'profile.GetCohortAttributes',
  input: z.object({ practitionerIds: z.array(uuid).max(5000) }),
  output: z.array(z.object({ practitionerId: uuid, fieldId: uuid.nullable(), subFieldId: uuid.nullable(), regionGroup: z.string().nullable(), practiceSettingCode: z.string().nullable() })),
});

/** `GetCredentialMix` (21 sync, datasheet "Who"): aggregates only, cells under k merged into "other". */
export const GetCredentialMix = queryDescriptor({
  name: 'profile.GetCredentialMix',
  input: z.object({ labOrgId: uuid, codes: z.array(z.string()).max(5000) }),
  output: z.object({
    k: z.number().int(),
    credentialMethods: z.array(z.object({ typeLabel: z.string(), method: z.string(), count: z.number().int() })),
    yearsInPractice: z.array(z.object({ band: z.string(), count: z.number().int() })),
    languages: z.array(z.object({ code: z.string(), count: z.number().int() })),
    practiceSettings: z.array(z.object({ code: z.string(), count: z.number().int() })),
    suppressedCells: z.number().int(),
  }),
});

/** `ExportPractitionerData` (10 DataExportWorkflow, system): this module's parts of the 34 §9.4 export (R-125). */
export const ExportPractitionerData = queryDescriptor({
  name: 'profile.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ module: z.literal('profile'), parts: z.record(z.string(), z.unknown()), files: z.array(z.object({ fileId: uuid, bucket: z.string(), purpose: z.string() })) }),
});
