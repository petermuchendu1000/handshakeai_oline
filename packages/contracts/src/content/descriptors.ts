/**
 * Typed query descriptors for module 23 Content & Benchmarks (33 §2.4 step 1), hand-written beside the generated
 * names in `queries.ts`. Other modules and the web app call 23's queries through these
 * (`ctx.query(GetLegalDocument, tx, { documentKey: 'privacy' })`); module 23 registers the implementations
 * (`defineQuery(descriptor, …)` in `modules/content/src/queries/`).
 *
 * Two descriptors are not in 23 §5.2 and were added in the build because downstream modules already call them
 * (reported): `content.GetLegalDocumentText` (14 §4.7 `GetSigningDocuments` needs the exact text and its hash) and
 * `content.GetPublishedEntry` (14 `PublishMatchingPolicy` checks its public summary is published).
 */
import { instantSchema, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { factsQueryInputSchema, factsQueryOutputSchema } from '../comms/descriptors';

const uuid = z.uuid();
const instant = instantSchema;
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

// ---------------------------------------------------------------------------------------------------------------
// Vocabularies (mirror the check constraints of 23 §2.2, so a caller can switch on them)
// ---------------------------------------------------------------------------------------------------------------

export const CONTENT_DOCUMENT_TYPES = [
  'page', 'field_page', 'service_page', 'story', 'guide', 'research_article', 'case_study', 'press_release',
  'help_article', 'faq_entry', 'ownership_disclosure',
] as const;
export type ContentDocumentType = (typeof CONTENT_DOCUMENT_TYPES)[number];

export const CONTENT_AUDIENCES = ['practitioner', 'lab', 'everyone'] as const;
export type ContentAudience = (typeof CONTENT_AUDIENCES)[number];

export const CONTENT_HELP_CATEGORIES = [
  'getting_started', 'qualifications', 'briefs_workspace', 'reviews_challenges', 'pay_tax', 'good_standing',
  'practice_record', 'account_security', 'protected_assignments',
  'lab_delivery', 'lab_quality', 'lab_security', 'lab_billing', 'lab_access',
] as const;
export type ContentHelpCategory = (typeof CONTENT_HELP_CATEGORIES)[number];

export const LEGAL_DOCUMENT_KEYS = [
  'terms', 'privacy', 'privacy_practitioners', 'privacy_requests_form', 'practitioner_agreement', 'client_terms',
  'dpa', 'cookies', 'subprocessors', 'accessibility', 'referral_terms', 'responsible_disclosure', 'work_log_policy',
] as const;
export type LegalDocumentKey = (typeof LEGAL_DOCUMENT_KEYS)[number];

export const LEGAL_ACCEPTANCE_CONTEXTS = ['sign_up', 'lab_sign_up', 'change_acknowledgement', 'form_submission'] as const;
export type LegalAcceptanceContext = (typeof LEGAL_ACCEPTANCE_CONTEXTS)[number];

export const CONSENT_TYPES = [
  'story_portrait', 'story_quote', 'story_video', 'named_credit_research', 'named_credit_case', 'open_door_press',
  'case_study_naming', 'client_logo', 'client_quote', 'named_to_client', 'monitoring_policy_ack',
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const CONSENT_SUBJECT_KINDS = ['practitioner', 'lab_org', 'external_person'] as const;
export const CONSENT_GRANTED_VIA = ['in_app', 'signed_form', 'email_confirmation', 'lab_admin_in_portal'] as const;

/** 25's Commitment Register claimability (25 §3.9) plus `unknown` when the status could not be read (AP11). */
export const CLAIMABILITIES = ['not_claimable', 'claimable', 'claimed', 'revoked', 'unknown'] as const;
export type Claimability = (typeof CLAIMABILITIES)[number];

/** The gate variant to render. `prelive` is the fail-closed default (23 §4.2, 35 R-116); matches `@pantheons/ui`. */
export const GATE_VARIANTS = ['live', 'prelive'] as const;
export type GateVariant = (typeof GATE_VARIANTS)[number];

export const DILIGENCE_CATEGORIES = [
  'ownership', 'governance', 'exclusivity', 'security_attestation', 'segregation', 'subprocessors', 'insurance',
  'classification_opinion', 'practitioner_agreement', 'ip_provenance', 'authenticity_policy', 'ai_act_support',
  'open_ledger', 'litigation', 'policy', 'questionnaire_prefill',
] as const;
export type DiligenceCategory = (typeof DILIGENCE_CATEGORIES)[number];

export const DILIGENCE_ACCESS_MODES = ['public', 'signed_in_lab', 'nda_request', 'on_call'] as const;
export const DOCUMENT_REQUEST_TYPES = ['documents', 'questionnaire', 'diligence_call'] as const;
export const SUBSCRIPTION_TOPICS = ['research', 'subprocessors', 'ownership', 'legal_changes'] as const;
export type SubscriptionTopic = (typeof SUBSCRIPTION_TOPICS)[number];
export const BENCHMARK_TASK_FAMILIES = ['pairwise_preference', 'rubric_grading', 'reference_response', 'verifier', 'agreement_ceiling', 'other'] as const;
export const BENCHMARK_SUBJECT_KINDS = ['model', 'expert_panel', 'expert_ceiling', 'baseline'] as const;

// ---------------------------------------------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------------------------------------------

/** One `definition_ref` per published figure (X11 as amended by 35 R-030). */
export const figureDefinitionRefSchema = z.object({
  kind: z.enum(['ledger_metric_version', 'benchmark_result', 'datasheet_field']),
  ref: z.string().min(1).max(200),
});

export const documentAuthorSchema = z.object({
  kind: z.enum(['staff', 'practitioner']),
  ref: z.string().nullable(),
  displayName: z.string(),
  field: z.string().nullable(),
  level: z.string().nullable(),
});

const documentSummarySchema = z.object({
  documentId: uuid,
  type: z.enum(CONTENT_DOCUMENT_TYPES),
  pageId: z.string().nullable(),
  route: z.string(),
  slug: z.string().nullable(),
  audience: z.enum(CONTENT_AUDIENCES),
  fieldId: uuid.nullable(),
  helpCategory: z.enum(CONTENT_HELP_CATEGORIES).nullable(),
  faqSection: z.string().nullable(),
  isCandid: z.boolean(),
  contextPageIds: z.array(z.string()),
  title: z.string(),
  summary: z.string().nullable(),
  readingMinutes: z.number().int().positive().nullable(),
  reviewByOn: civilDate,
  isReviewOverdue: z.boolean(),
  updatedAt: instant,
});
export type ContentDocumentSummary = z.output<typeof documentSummarySchema>;

const legalVersionStripSchema = z.object({
  versionId: uuid,
  versionLabel: z.string(),
  effectiveOn: civilDate,
  publishedAt: instant,
  isMaterial: z.boolean(),
  changeSummary: z.string(),
  status: z.enum(['scheduled', 'in_force', 'superseded', 'withdrawn']),
});

// ---------------------------------------------------------------------------------------------------------------
// Documents and listings
// ---------------------------------------------------------------------------------------------------------------

/** `GetPageByRoute` (23 §5.2): the published document and its current version at a route. Null when not published. */
export const GetPageByRoute = queryDescriptor({
  name: 'content.GetPageByRoute',
  input: z.object({ route: z.string().min(1).max(300), locale: z.string().default('en') }),
  output: z.object({
    document: documentSummarySchema,
    versionId: uuid,
    versionNo: z.number().int().positive(),
    bodyText: z.string(),
    frontmatter: z.record(z.string(), z.unknown()),
    ledgerMetricKeys: z.array(z.string()),
    figureDefinitionRefs: z.array(figureDefinitionRefSchema),
    benchmarkVersionIds: z.array(uuid),
    copyGateKeys: z.array(z.string()),
    accountPanels: z.array(z.string()),
    mediaAssetIds: z.array(uuid),
    authors: z.array(documentAuthorSchema),
    correctionNote: z.string().nullable(),
    publishedAt: instant,
    isIndexable: z.boolean(),
  }).nullable(),
});

/** `ListDocuments` (23 §5.2): listings for M-14, M-22, M-23, M-39, M-41 and the E-52 category grid. */
export const ListDocuments = queryDescriptor({
  name: 'content.ListDocuments',
  input: z.object({
    type: z.enum(CONTENT_DOCUMENT_TYPES).nullable().default(null),
    types: z.array(z.enum(CONTENT_DOCUMENT_TYPES)).default([]),
    audience: z.enum(CONTENT_AUDIENCES).nullable().default(null),
    fieldId: uuid.nullable().default(null),
    helpCategory: z.enum(CONTENT_HELP_CATEGORIES).nullable().default(null),
    contextPageId: z.string().nullable().default(null),
    isCandid: z.boolean().nullable().default(null),
    limit: z.number().int().min(1).max(200).default(50),
    cursor: z.string().nullable().default(null),
  }),
  output: z.object({
    items: z.array(documentSummarySchema),
    nextCursor: z.string().nullable(),
  }),
});

/** `GetSitemap` (23 §5.2): every published, indexable route this module owns, with its last change. */
export const GetSitemap = queryDescriptor({
  name: 'content.GetSitemap',
  input: z.object({}),
  output: z.object({
    entries: z.array(z.object({ route: z.string(), lastModified: instant, type: z.enum(CONTENT_DOCUMENT_TYPES) })),
  }),
});

/**
 * `GetPublishedEntry` (added in the build for 14 `PublishMatchingPolicy`): is the content entry behind a key
 * published, and which version is current. The key matches a document's frontmatter `entry_key`, its route or its
 * slug.
 */
export const GetPublishedEntry = queryDescriptor({
  name: 'content.GetPublishedEntry',
  input: z.object({ key: z.string().min(1).max(200) }),
  output: z.object({ key: z.string(), published: z.boolean(), versionRef: z.string().nullable() }),
});

// ---------------------------------------------------------------------------------------------------------------
// Legal hub
// ---------------------------------------------------------------------------------------------------------------

/** `GetLegalDocument` (23 §5.2): the version in force (or `?v=`), plain summary, change strip and pending banner. */
export const GetLegalDocument = queryDescriptor({
  name: 'content.GetLegalDocument',
  input: z.object({
    documentKey: z.enum(LEGAL_DOCUMENT_KEYS),
    versionLabel: z.string().regex(/^v[0-9]+\.[0-9]+$/).nullable().default(null),
  }),
  output: z.object({
    legalDocumentId: uuid,
    documentKey: z.enum(LEGAL_DOCUMENT_KEYS),
    pageId: z.string(),
    route: z.string(),
    audience: z.enum(['everyone', 'practitioners', 'labs']),
    hubGroup: z.enum(['everyone', 'practitioners', 'labs', 'security']),
    /** The version this answer is about: the one in force, or the requested `?v=` archive version. */
    versionId: uuid,
    versionNo: z.number().int().positive(),
    versionLabel: z.string(),
    effectiveOn: civilDate,
    publishedAt: instant,
    isMaterial: z.boolean(),
    nonMaterialReason: z.string().nullable(),
    plainSummary: z.array(z.string()),
    changeSummary: z.string(),
    sourceSha256: sha256,
    pdfFileId: uuid.nullable(),
    docxFileId: uuid.nullable(),
    status: z.enum(['scheduled', 'in_force', 'superseded', 'withdrawn']),
    /** True when the requested version is an archive copy: the page shows the "older version" banner (§3.3). */
    isArchive: z.boolean(),
    supersededAt: instant.nullable(),
    /** The scheduled version, if one is pending: drives the S-13/S-15 pending-change banner. */
    pendingVersion: legalVersionStripSchema.nullable(),
    /** Last three versions for "What changed". */
    changeStrip: z.array(legalVersionStripSchema),
    /** "You accepted v3.2" for the signed-in owner only; null for anonymous callers. */
    ownAcceptance: z.object({ versionLabel: z.string(), acceptedAt: instant, context: z.enum(LEGAL_ACCEPTANCE_CONTEXTS) }).nullable(),
  }).nullable(),
});

/** `GetLegalDocumentDiff` (23 §5.2): the precomputed diff artefact between two versions (built at deploy). */
export const GetLegalDocumentDiff = queryDescriptor({
  name: 'content.GetLegalDocumentDiff',
  input: z.object({
    documentKey: z.enum(LEGAL_DOCUMENT_KEYS),
    fromVersionLabel: z.string().regex(/^v[0-9]+\.[0-9]+$/),
    toVersionLabel: z.string().regex(/^v[0-9]+\.[0-9]+$/).nullable().default(null),
  }),
  output: z.object({
    documentKey: z.enum(LEGAL_DOCUMENT_KEYS),
    fromVersionLabel: z.string(),
    toVersionLabel: z.string(),
    /** Null when the artefact for this pair was not shipped with the release: the page says so and links both. */
    artefact: z.object({
      sections: z.array(z.object({ anchor: z.string(), title: z.string(), change: z.enum(['added', 'removed', 'changed', 'unchanged']) })),
      fileId: uuid.nullable(),
    }).nullable(),
  }).nullable(),
});

/**
 * `GetLegalDocumentText` (added in the build for 14 `GetSigningDocuments`): the exact text of a legal version with
 * its hash, so a signature is offered only when the text has not changed (C19). `versionRef` is a version id, a
 * `lgv_…` typed id, or `<document_key>@<version_label>`.
 */
export const GetLegalDocumentText = queryDescriptor({
  name: 'content.GetLegalDocumentText',
  input: z.object({ versionRef: z.string().min(1).max(200), summaryVersionRef: z.string().min(1).max(200).nullable().default(null) }),
  output: z.object({ html: z.string(), sha256, summaryHtml: z.string().nullable() }),
});

/** `GetLegalAcceptanceStatus` (23 §5.2): documents the signed-in user still has to acknowledge (S-01, E-15, L-01). */
export const GetLegalAcceptanceStatus = queryDescriptor({
  name: 'content.GetLegalAcceptanceStatus',
  input: z.object({}),
  output: z.object({
    pending: z.array(z.object({
      legalDocumentId: uuid,
      documentKey: z.enum(LEGAL_DOCUMENT_KEYS),
      route: z.string(),
      versionId: uuid,
      versionLabel: z.string(),
      effectiveOn: civilDate,
      isMaterial: z.boolean(),
      changeSummary: z.string(),
      previousVersionLabel: z.string().nullable(),
    })),
    accepted: z.array(z.object({ documentKey: z.enum(LEGAL_DOCUMENT_KEYS), versionLabel: z.string(), acceptedAt: instant })),
  }),
});

// ---------------------------------------------------------------------------------------------------------------
// Copy gates
// ---------------------------------------------------------------------------------------------------------------

/**
 * `GetCopyGate` (23 §5.2, §4.2): the variant and message key to render. An unknown or retired gate answers
 * `exists: false` with the pre-live variant, so a surface never shows a commitment as live by accident (AP11).
 */
export const GetCopyGate = queryDescriptor({
  name: 'content.GetCopyGate',
  input: z.object({ key: z.string().min(1).max(200) }),
  output: z.object({
    key: z.string(),
    exists: z.boolean(),
    variant: z.enum(GATE_VARIANTS),
    commitmentId: z.string().nullable(),
    messageKey: z.string().nullable(),
    claimability: z.enum(CLAIMABILITIES),
    claimabilityAsOf: instant.nullable(),
    cacheTag: z.string(),
  }),
});

/** `GetCopyGates` (build addition): one round trip for a page that renders several gates. */
export const GetCopyGates = queryDescriptor({
  name: 'content.GetCopyGates',
  input: z.object({ keys: z.array(z.string().min(1).max(200)).max(100) }),
  output: z.object({ gates: z.array(GetCopyGate.output) }),
});

// ---------------------------------------------------------------------------------------------------------------
// Help centre
// ---------------------------------------------------------------------------------------------------------------

/** `SearchHelpArticles` (23 §5.2, §4.5): FTS over published versions with a trigram fallback on titles. */
export const SearchHelpArticles = queryDescriptor({
  name: 'content.SearchHelpArticles',
  input: z.object({
    query: z.string().max(200),
    audience: z.enum(CONTENT_AUDIENCES).nullable().default(null),
    helpCategory: z.enum(CONTENT_HELP_CATEGORIES).nullable().default(null),
    limit: z.number().int().min(1).max(50).default(10),
  }),
  output: z.object({
    results: z.array(z.object({
      documentId: uuid,
      versionId: uuid,
      route: z.string(),
      title: z.string(),
      snippet: z.string(),
      helpCategory: z.enum(CONTENT_HELP_CATEGORIES).nullable(),
      audience: z.enum(CONTENT_AUDIENCES),
      rank: z.number(),
    })),
    matchKind: z.enum(['full_text', 'trigram', 'none']),
  }),
});

/** `GetHelpArticle` (23 §5.2, §4.5): body, owner, updated date, account panel kinds and governed-by links. */
export const GetHelpArticle = queryDescriptor({
  name: 'content.GetHelpArticle',
  input: z.object({ route: z.string().min(1).max(300).nullable().default(null), documentId: uuid.nullable().default(null) }),
  output: z.object({
    document: documentSummarySchema,
    versionId: uuid,
    bodyText: z.string(),
    frontmatter: z.record(z.string(), z.unknown()),
    accountPanels: z.array(z.string()),
    governedBy: z.array(z.object({ documentKey: z.enum(LEGAL_DOCUMENT_KEYS), route: z.string(), label: z.string() })),
    copyGateKeys: z.array(z.string()),
  }).nullable(),
});

// ---------------------------------------------------------------------------------------------------------------
// Benchmarks
// ---------------------------------------------------------------------------------------------------------------

export const benchmarkResultRowSchema = z.object({
  resultId: uuid,
  subjectKind: z.enum(BENCHMARK_SUBJECT_KINDS),
  subjectName: z.string(),
  subjectVersion: z.string().nullable(),
  metricKey: z.string(),
  value: z.string(),
  ciLow: z.string().nullable(),
  ciHigh: z.string().nullable(),
  nItems: z.number().int(),
  /** Suppressed below 5 raters (00 §4); the row then reports null. */
  nRaters: z.number().int().nullable(),
  source: z.enum(['measured_by_us', 'reported_by_vendor']),
  definitionRef: z.string(),
  evaluatedOn: civilDate,
  /** Rows whose confidence intervals overlap share a band (23 §4.7 P3). */
  rankBand: z.number().int().positive(),
});

export const ListBenchmarks = queryDescriptor({
  name: 'content.ListBenchmarks',
  input: z.object({ fieldId: uuid.nullable().default(null), taskFamily: z.enum(BENCHMARK_TASK_FAMILIES).nullable().default(null) }),
  output: z.object({
    items: z.array(z.object({
      benchmarkId: uuid,
      slug: z.string(),
      title: z.string(),
      taskFamily: z.enum(BENCHMARK_TASK_FAMILIES),
      description: z.string(),
      licence: z.string(),
      fieldIds: z.array(uuid),
      status: z.enum(['published', 'retired']),
      currentVersionNo: z.number().int().positive().nullable(),
      itemCount: z.number().int().nonnegative().nullable(),
      isDatasetPublic: z.boolean(),
      releasedOn: civilDate.nullable(),
      methodRoute: z.string().nullable(),
    })),
  }),
});

export const GetLeaderboard = queryDescriptor({
  name: 'content.GetLeaderboard',
  input: z.object({ slug: z.string().min(1).max(120), versionNo: z.number().int().positive().nullable().default(null), metricKey: z.string().nullable().default(null) }),
  output: z.object({
    benchmarkId: uuid,
    slug: z.string(),
    title: z.string(),
    taskFamily: z.enum(BENCHMARK_TASK_FAMILIES),
    licence: z.string(),
    versionId: uuid,
    versionNo: z.number().int().positive(),
    methodVersion: z.string(),
    methodRoute: z.string().nullable(),
    status: z.enum(['published', 'superseded', 'retracted']),
    retractionNote: z.string().nullable(),
    releasedOn: civilDate.nullable(),
    itemCount: z.number().int().nonnegative(),
    usesClientData: z.boolean(),
    isDatasetPublic: z.boolean(),
    datasetFileId: uuid.nullable(),
    datasetSha256: sha256.nullable(),
    metrics: z.array(z.object({ key: z.string(), label: z.string(), higherIsBetter: z.boolean(), rows: z.array(benchmarkResultRowSchema) })),
  }).nullable(),
});

// ---------------------------------------------------------------------------------------------------------------
// Diligence, document requests, press
// ---------------------------------------------------------------------------------------------------------------

export const ListDiligenceDocuments = queryDescriptor({
  name: 'content.ListDiligenceDocuments',
  input: z.object({
    category: z.enum(DILIGENCE_CATEGORIES).nullable().default(null),
    categories: z.array(z.enum(DILIGENCE_CATEGORIES)).default([]),
    includePending: z.boolean().default(true),
  }),
  output: z.object({
    items: z.array(z.object({
      diligenceDocumentId: uuid,
      seriesKey: z.string(),
      category: z.enum(DILIGENCE_CATEGORIES),
      title: z.string(),
      versionLabel: z.string(),
      documentOn: civilDate.nullable(),
      /** The true status in words (C16, D-14); never a claim of certification. */
      statusLine: z.string(),
      accessMode: z.enum(DILIGENCE_ACCESS_MODES),
      jurisdiction: z.string().nullable(),
      expectedOn: civilDate.nullable(),
      status: z.enum(['pending', 'current']),
      /** True when the caller may be given a file link without filing a request. */
      isFileReadable: z.boolean(),
      fileId: uuid.nullable(),
    })),
  }),
});

export const ListDocumentRequests = queryDescriptor({
  name: 'content.ListDocumentRequests',
  input: z.object({ labOrgId: uuid.nullable().default(null), openOnly: z.boolean().default(false), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    items: z.array(z.object({
      documentRequestId: uuid,
      ref: z.string(),
      requesterKind: z.enum(['lab_member', 'prospect']),
      labOrgId: uuid.nullable(),
      organisationName: z.string().nullable(),
      requestType: z.enum(DOCUMENT_REQUEST_TYPES),
      ndaStatus: z.enum(['not_required', 'pending', 'signed']),
      status: z.enum(['submitted', 'nda_pending', 'in_progress', 'fulfilled', 'declined', 'withdrawn']),
      declineReason: z.string().nullable(),
      dueAt: instant,
      isOverdue: z.boolean(),
      submittedAt: instant,
      fulfilledAt: instant.nullable(),
      itemCount: z.number().int().nonnegative(),
      releasedCount: z.number().int().nonnegative(),
    })),
  }),
});

export const ListPressRequests = queryDescriptor({
  name: 'content.ListPressRequests',
  input: z.object({ openOnly: z.boolean().default(false), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    items: z.array(z.object({
      pressRequestId: uuid,
      ref: z.string(),
      requestKind: z.enum(['press_desk', 'open_door']),
      outlet: z.string(),
      beat: z.string().nullable(),
      topic: z.string(),
      fieldId: uuid.nullable(),
      deadlineOn: civilDate.nullable(),
      status: z.enum(['submitted', 'acknowledged', 'matching', 'forwarded', 'closed', 'declined']),
      ackDueAt: instant,
      isAckOverdue: z.boolean(),
      forwardedCount: z.number().int().nonnegative(),
      createdAt: instant,
    })),
  }),
});

// ---------------------------------------------------------------------------------------------------------------
// Consents, subscribers, health, export
// ---------------------------------------------------------------------------------------------------------------

export const GetConsents = queryDescriptor({
  name: 'content.GetConsents',
  input: z.object({ labOrgId: uuid.nullable().default(null), includeInactive: z.boolean().default(true) }),
  output: z.object({
    items: z.array(z.object({
      consentId: uuid,
      consentType: z.enum(CONSENT_TYPES),
      subjectKind: z.enum(CONSENT_SUBJECT_KINDS),
      practitionerId: uuid.nullable(),
      labOrgId: uuid.nullable(),
      scope: z.record(z.string(), z.unknown()),
      grantedVia: z.enum(CONSENT_GRANTED_VIA),
      grantedAt: instant,
      expiresOn: civilDate.nullable(),
      isPaidContribution: z.boolean(),
      status: z.enum(['active', 'revoked', 'expired']),
      revokedAt: instant.nullable(),
      withdrawalDueAt: instant.nullable(),
      withdrawalCompletedAt: instant.nullable(),
      /** True when the caller may revoke it themselves (the subject, any time, no reason needed). */
      isRevocableByCaller: z.boolean(),
      /** Routes this consent currently keeps published, so "Withdraw" can say what it removes. */
      coveredRoutes: z.array(z.string()),
    })),
  }),
});

/**
 * `ListTopicSubscribers` (23 §5.2, integration round 2): confirmed subscribers of one topic for 22's send step.
 * `app_system` only. A signed-in subscriber is returned as a user id; otherwise as a send handle that 22 resolves
 * to the address inside the send. The address itself is never returned.
 */
export const ListTopicSubscribers = queryDescriptor({
  name: 'content.ListTopicSubscribers',
  input: z.object({ topic: z.enum(SUBSCRIPTION_TOPICS), limit: z.number().int().min(1).max(5000).default(1000) }),
  output: z.object({
    recipients: z.array(z.object({
      subscriptionId: uuid,
      userId: uuid.nullable(),
      labOrgId: uuid.nullable(),
      sendHandle: z.string().nullable(),
      confirmedAt: instant,
    })),
  }),
});

export const GetContentHealth = queryDescriptor({
  name: 'content.GetContentHealth',
  input: z.object({}),
  output: z.object({
    overdueReviews: z.array(z.object({ documentId: uuid, route: z.string(), title: z.string(), reviewByOn: civilDate, ownerStaffId: uuid, daysOverdue: z.number().int() })),
    unsyncedReleases: z.array(z.object({ release: z.string(), documentCount: z.number().int() })),
    unhelpfulArticles: z.array(z.object({ documentId: uuid, route: z.string(), title: z.string(), votes: z.number().int(), unhelpfulBps: z.number().int() })),
    gateDrift: z.array(z.object({ key: z.string(), commitmentId: z.string(), cachedClaimability: z.enum(CLAIMABILITIES), claimabilityAsOf: instant.nullable() })),
    counts: z.object({
      publishedDocuments: z.number().int().nonnegative(),
      overdueReviews: z.number().int().nonnegative(),
      openDocumentRequests: z.number().int().nonnegative(),
      overdueDocumentRequests: z.number().int().nonnegative(),
      unacknowledgedPressRequests: z.number().int().nonnegative(),
      revokedConsentsPastWithdrawal: z.number().int().nonnegative(),
      gatesLive: z.number().int().nonnegative(),
      gatesPrelive: z.number().int().nonnegative(),
    }),
  }),
});

/** `ExportPractitionerData` (23 §5.2, 34 §9.4; 35 R-125): 23's parts of one practitioner's export. */
export const ExportPractitionerData = queryDescriptor({
  name: 'content.ExportPractitionerData',
  input: z.object({ practitionerId: uuid, userId: uuid.nullable().default(null) }),
  output: z.object({
    consents: z.array(z.object({ consentType: z.enum(CONSENT_TYPES), scope: z.record(z.string(), z.unknown()), status: z.string(), grantedAt: instant, revokedAt: instant.nullable(), expiresOn: civilDate.nullable() })),
    legalAcceptances: z.array(z.object({ documentKey: z.string(), versionLabel: z.string(), context: z.string(), acceptedAt: instant })),
    updateSubscriptions: z.array(z.object({ topic: z.enum(SUBSCRIPTION_TOPICS), status: z.string(), confirmedAt: instant.nullable() })),
    articleFeedback: z.array(z.object({ route: z.string(), isHelpful: z.boolean(), comment: z.string().nullable(), recordedAt: instant })),
    documents: z.array(z.object({ route: z.string(), title: z.string(), role: z.enum(['author', 'contributor']), publishedAt: instant })),
  }),
});

/**
 * `GetSubscriptionContact` (22, system): the subscriber's address and the confirm token at send time.
 *
 * This is a **facts query** — `notification_types.facts_query` for the content subscription notices — so it answers
 * 22's facts contract and nothing else: 22 parses every facts query with `factsQueryOutputSchema`, and a different
 * shape is `FACTS_UNAVAILABLE (OUTPUT_SHAPE)`, which renders and sends nothing. The recipient is a `visitor`, so
 * the address is read here rather than carried in the event (22 §3.6, 00 §9.1), and 22 resolves the public origin
 * for that kind (`CommsOrigins.public`).
 *
 * The facts are **tokens, not URLs**: the template owns the link (`ctaRoute`, filled with the facts and prefixed
 * with the origin 22 picked), so the confirm link lands on the public host without 23 having to know that host.
 * Only 23 can mint the token — `subscriptionToken()` computes it from 23's keyed hasher port.
 *
 * `stillRelevant: false` cancels the send: an address that is already confirmed never gets a second confirmation
 * email, which is also what keeps "already subscribed" from being observable (the page answers the same either way).
 */
export const GetSubscriptionContact = queryDescriptor({
  name: 'content.GetSubscriptionContact',
  input: factsQueryInputSchema,
  output: factsQueryOutputSchema,
});

/** Every query descriptor module 23 implements, for the registry and the contract tests. */
export const contentQueryDescriptors = [
  GetPageByRoute, ListDocuments, GetSitemap, GetPublishedEntry,
  GetLegalDocument, GetLegalDocumentDiff, GetLegalDocumentText, GetLegalAcceptanceStatus,
  GetCopyGate, GetCopyGates,
  SearchHelpArticles, GetHelpArticle,
  ListBenchmarks, GetLeaderboard,
  ListDiligenceDocuments, ListDocumentRequests, ListPressRequests,
  GetConsents, ListTopicSubscribers, GetContentHealth, ExportPractitionerData, GetSubscriptionContact,
] as const;
