/**
 * Typed query descriptors of module 19 (19 §5.2), hand-written beside the generated name lists. Other modules call
 * them through the query registry (`ctx.query(GetLevel, tx, { practitionerId, fieldId })`); module 19 registers the
 * implementations. Two staff and lab read models the pages need are added and reported as drift:
 * `ListRecordDescriptions` (L-04 panel, A-07) and `ListLevelCriteriaVersions` (A-12 levels tab).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { ledgerFigureSchema } from '../ledger/descriptors';

const uuid = z.uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string();

export const RECORD_LEVEL_CODES = ['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead'] as const;
export const levelCodeSchema = z.enum(RECORD_LEVEL_CODES);
export const visibilitySchema = z.enum(['private', 'link', 'public']);

export const verifyCodeViewSchema = z.object({ code: z.string(), status: z.enum(['valid', 'revoked', 'superseded']), issuedAt: instant, fingerprint: z.string() });

export const recordEntryViewSchema = z.object({
  entryId: uuid,
  lineageId: uuid,
  versionNo: z.number().int(),
  entryType: z.enum(['engagement', 'qualification', 'level', 'reference_letter']),
  status: z.enum(['in_progress', 'final', 'superseded']),
  title: z.string().nullable(),
  sectorLabel: z.string().nullable(),
  clientDisplayName: z.string().nullable(),
  namedCreditAvailable: z.boolean(),
  descriptionState: z.enum(['pending_client', 'resolved']).nullable(),
  fieldId: uuid.nullable(),
  role: z.string().nullable(),
  startedOn: day.nullable(),
  endedOn: day.nullable(),
  facts: z.record(z.string(), z.unknown()),
  visibility: visibilitySchema,
  showClientName: z.boolean(),
  showOutcomeReason: z.boolean(),
  showHours: z.boolean(),
  visibilityLockVersion: z.number().int(),
  underReview: z.boolean(),
  verifyCode: verifyCodeViewSchema.nullable(),
  finalisedAt: instant.nullable(),
  supersededVersions: z.number().int(),
});
export type RecordEntryView = z.infer<typeof recordEntryViewSchema>;

export const credentialViewSchema = z.object({ credentialId: uuid, typeLabel: z.string(), issuerLabel: z.string().nullable(), method: z.string(), verifiedOn: day.nullable(), status: z.enum(['verified', 'expired']), expiredOn: day.nullable(), hidden: z.boolean() });

export const mastheadSchema = z.object({
  holderName: z.string().nullable(),
  recordRef: z.string(),
  headlineLevel: levelCodeSchema.nullable(),
  fields: z.array(z.object({ fieldId: uuid, label: z.string().nullable(), levelCode: levelCodeSchema })),
  practitionerSince: instant.nullable(),
  lastUpdated: instant.nullable(),
  credentials: z.array(credentialViewSchema),
  credentialsAvailable: z.boolean(),
});

export const GetRecord = queryDescriptor({
  name: 'record.GetRecord',
  input: z.object({ practitionerId: uuid.optional() }),
  output: z.object({
    masthead: mastheadSchema,
    summary: z.object({ engagementsCompleted: z.number().int(), briefsAccepted: z.number().int(), reviewAgreementBps: z.number().int().nullable(), reviewN: z.number().int(), fieldCount: z.number().int(), hoursLogged: z.number().nullable() }),
    entries: z.array(recordEntryViewSchema),
    letters: z.array(z.object({ letterId: uuid, signerRoleLabel: z.string().nullable(), signedAt: instant.nullable(), purpose: z.string(), verifyCode: verifyCodeViewSchema.nullable() })),
    levelHistory: z.array(z.object({ fieldId: uuid, levelCode: levelCodeSchema, previousLevelCode: levelCodeSchema.nullable(), direction: z.string(), source: z.string(), effectiveAt: instant })),
    sharing: z.object({ paused: z.boolean(), pausedSince: instant.nullable(), defaultVisibility: visibilitySchema, settingsLockVersion: z.number().int(), showHours: z.boolean() }),
    snapshots: z.array(z.object({ snapshotId: uuid, renderStatus: z.enum(['queued', 'rendered', 'failed']), recordedAt: instant })),
    directoryViewsThisMonth: z.number().int().nullable(),
    verifyLookups: z.number().int(),
  }),
});

export const publicEntrySchema = z.object({
  lineageId: uuid,
  entryType: z.string(),
  title: z.string().nullable(),
  sectorLabel: z.string().nullable(),
  clientDisplayName: z.string().nullable(),
  startedOn: day.nullable(),
  endedOn: day.nullable(),
  role: z.string().nullable(),
  facts: z.record(z.string(), z.unknown()),
  verifyCode: z.string().nullable(),
});

export const GetPublicRecord = queryDescriptor({
  name: 'record.GetPublicRecord',
  input: z.object({ handle: z.string().min(1).max(60) }),
  output: z.object({
    state: z.enum(['enabled', 'not_shared', 'released', 'not_found', 'redirect']),
    handle: z.string().nullable(),
    isIndexable: z.boolean(),
    sections: z.array(z.string()),
    masthead: mastheadSchema.nullable(),
    entries: z.array(publicEntrySchema),
    asOf: instant.nullable(),
  }),
});

export const GetSharingSettings = queryDescriptor({
  name: 'record.GetSharingSettings',
  input: z.object({}),
  output: z.object({
    recordRef: z.string(),
    defaultVisibility: visibilitySchema,
    publicSections: z.array(z.string()),
    showHours: z.boolean(),
    showReviewSummariesPublicly: z.boolean(),
    hiddenCredentialIds: z.array(uuid),
    paused: z.boolean(),
    settingsLockVersion: z.number().int(),
    handle: z.object({ handle: z.string(), status: z.enum(['enabled', 'disabled', 'released']), isIndexable: z.boolean() }).nullable(),
    entries: z.array(recordEntryViewSchema),
    links: z.array(z.object({ shareLinkId: uuid, kind: z.enum(['private_link', 'pdf_only']), sections: z.array(z.string()), itemCount: z.number().int(), createdAt: instant, expiresAt: instant.nullable(), maxViews: z.number().int().nullable(), viewCount: z.number().int(), status: z.enum(['active', 'revoked', 'expired']) })),
    snapshots: z.array(z.object({ snapshotId: uuid, renderStatus: z.enum(['queued', 'rendered', 'failed']), recordedAt: instant, verifyCode: verifyCodeViewSchema.nullable() })),
    preview: z.object({ entries: z.array(publicEntrySchema) }),
  }),
});

/** Decrypts one active link's token for "Copy link" (E-36); owner only, never in a list. */
export const GetShareLinkToken = queryDescriptor({
  name: 'record.GetShareLinkToken',
  input: z.object({ shareLinkId: uuid }),
  output: z.object({ token: z.string() }),
});

export const ResolveShareLink = queryDescriptor({
  name: 'record.ResolveShareLink',
  input: z.object({ token: z.string().min(1).max(200) }),
  output: z.object({
    state: z.enum(['active', 'withdrawn', 'expired', 'not_found']),
    kind: z.enum(['private_link', 'pdf_only']).nullable(),
    sections: z.array(z.string()),
    masthead: mastheadSchema.nullable(),
    entries: z.array(publicEntrySchema),
    letters: z.array(z.object({ letterId: uuid, signerRoleLabel: z.string().nullable(), signedOn: day.nullable(), verifyCode: z.string().nullable() })),
  }),
});

export const verifyResultSchema = z.object({
  state: z.enum(['valid', 'superseded', 'revoked', 'unavailable', 'not_found', 'rate_limited']),
  code: z.string().nullable(),
  targetType: z.enum(['record_entry', 'reference_letter', 'record_snapshot']).nullable(),
  issuedAt: instant.nullable(),
  statusChangedAt: instant.nullable(),
  fingerprint: z.string().nullable(),
  signingKeyRef: z.string().nullable(),
  holderName: z.string().nullable(),
  recordRef: z.string().nullable(),
  facts: z.record(z.string(), z.unknown()).nullable(),
  currentCode: z.string().nullable(),
  resignedAt: instant.nullable(),
});
export type VerifyResult = z.infer<typeof verifyResultSchema>;

export const VerifyCode = queryDescriptor({
  name: 'record.VerifyCode',
  input: z.object({ code: z.string().max(40) }),
  output: verifyResultSchema,
});

/** The JSON variant of the verify page (19 §4.4 item 5): canonical payload, signature and key for an offline check. */
export const GetVerifyPayload = queryDescriptor({
  name: 'record.GetVerifyPayload',
  input: z.object({ code: z.string().max(40) }),
  output: z.object({ code: z.string(), state: z.string(), keyRef: z.string(), originalKeyRef: z.string(), signature: z.string(), payload: z.string(), payloadSha256: z.string(), resignedAt: instant.nullable() }).nullable(),
});

export const GetSigningKeys = queryDescriptor({
  name: 'record.GetSigningKeys',
  input: z.object({}),
  output: z.object({ keys: z.array(z.object({ keyRef: z.string(), algorithm: z.literal('Ed25519'), publicKey: z.string(), fingerprintSha256: z.string(), status: z.enum(['active', 'retired', 'compromised']), activatedAt: instant.nullable(), retiredAt: instant.nullable(), compromisedAt: instant.nullable() })) }),
});

export const letterRequestViewSchema = z.object({
  requestId: uuid,
  fieldId: uuid,
  purpose: z.string(),
  status: z.enum(['unassigned', 'with_signer', 'drafting', 'signed', 'declined', 'withdrawn']),
  signer: z.object({ userId: uuid, name: z.string().nullable(), levelCode: z.string().nullable() }).nullable(),
  signByOn: day.nullable(),
  requestedAt: instant,
  declineReasonCode: z.string().nullable(),
  declineText: z.string().nullable(),
  alternativeOffered: z.string().nullable(),
  letterId: uuid.nullable(),
  letterVerifyCode: z.string().nullable(),
  coveredLineageIds: z.array(uuid),
});

export const ListReferenceLetters = queryDescriptor({
  name: 'record.ListReferenceLetters',
  input: z.object({}),
  output: z.object({
    eligible: z.boolean(),
    eligibleFrom: day.nullable(),
    coverable: z.array(z.object({ lineageId: uuid, entryType: z.string(), title: z.string().nullable(), fieldId: uuid.nullable() })),
    requests: z.array(letterRequestViewSchema),
    signBusinessDays: z.number().int().nullable(),
  }),
});

export const GetReferenceLetter = queryDescriptor({
  name: 'record.GetReferenceLetter',
  input: z.object({ letterId: uuid }),
  output: z.object({
    mode: z.enum(['owner', 'signer']),
    letterId: uuid,
    requestId: uuid,
    status: z.enum(['draft', 'signed']),
    requestStatus: z.string(),
    purpose: z.string(),
    body: z.string().nullable(),
    claims: z.array(z.object({ claim_key: z.string(), entry_lineage_id: uuid.nullable(), entry_version_id: uuid.nullable(), text: z.string() })),
    signerRoleLabel: z.string().nullable(),
    signedAt: instant.nullable(),
    verifyCode: z.string().nullable(),
    lockVersion: z.number().int(),
    noteToSigner: z.string().nullable(),
    hasPdf: z.boolean(),
  }),
});

export const ListLetterRequestsForSigner = queryDescriptor({
  name: 'record.ListLetterRequestsForSigner',
  input: z.object({}),
  output: z.array(z.object({ requestId: uuid, letterId: uuid.nullable(), purpose: z.string(), status: z.string(), signByOn: day.nullable(), fieldId: uuid, coveredCount: z.number().int() })),
});

export const criterionResultSchema = z.object({
  key: z.string(),
  label_key: z.string(),
  source: z.string(),
  value: z.number().nullable(),
  n: z.number().int(),
  threshold: z.number(),
  comparator: z.string(),
  min_n: z.number().int(),
  met: z.boolean(),
  as_of: z.string().nullable(),
  source_query: z.string(),
  what_would_meet: z.record(z.string(), z.unknown()),
});

export const ladderStepSchema = z.object({
  levelCode: levelCodeSchema,
  rank: z.number().int(),
  capabilities: z.array(z.string()),
  criteriaVersionId: uuid.nullable(),
  criteriaStatus: z.enum(['published', 'none']),
  decisionMode: z.enum(['automatic', 'application']).nullable(),
  deciderRule: z.string().nullable(),
  requiresCalibration: z.boolean(),
  criteria: z.array(z.object({ key: z.string(), label_key: z.string(), source: z.string(), comparator: z.string(), threshold: z.number(), window: z.string(), min_n: z.number().int() })),
  payStep: z.object({ label: z.string(), asOf: z.string() }).nullable(),
  holders: ledgerFigureSchema.nullable(),
});

export const GetLevelLadder = queryDescriptor({
  name: 'record.GetLevelLadder',
  input: z.object({ fieldId: uuid.optional() }),
  output: z.object({ steps: z.array(ladderStepSchema), payAvailable: z.boolean() }),
});

export const GetLevelProgress = queryDescriptor({
  name: 'record.GetLevelProgress',
  input: z.object({ fieldId: uuid.optional() }),
  output: z.object({
    fields: z.array(z.object({
      fieldId: uuid,
      fieldLabel: z.string().nullable(),
      levelCode: levelCodeSchema,
      since: instant,
      nextLevel: levelCodeSchema.nullable(),
      progress: z.object({ criteriaVersionId: uuid, results: z.array(criterionResultSchema), allMet: z.boolean(), evaluatedAt: instant, underReviewNote: z.string().nullable() }).nullable(),
      openApplication: z.object({ applicationId: uuid, status: z.string(), decisionDueOn: day.nullable(), deciderKind: z.string().nullable() }).nullable(),
      lastDeclined: z.object({ applicationId: uuid, decidedAt: instant.nullable(), reasons: z.array(z.record(z.string(), z.unknown())), drId: uuid.nullable() }).nullable(),
    })),
    ladder: z.array(ladderStepSchema),
    history: z.array(z.object({ fieldId: uuid, levelCode: levelCodeSchema, previousLevelCode: levelCodeSchema.nullable(), direction: z.string(), source: z.string(), effectiveAt: instant })),
    decisionBusinessDays: z.number().int().nullable(),
  }),
});

export const GetLevel = queryDescriptor({
  name: 'record.GetLevel',
  input: z.object({ practitionerId: uuid, fieldId: uuid.optional() }),
  output: z.object({
    field: z.object({ fieldId: uuid, levelCode: levelCodeSchema, rank: z.number().int(), since: instant }).nullable(),
    byField: z.array(z.object({ fieldId: uuid, levelCode: levelCodeSchema, rank: z.number().int(), since: instant })),
    headline: z.object({ levelCode: levelCodeSchema, rank: z.number().int() }).nullable(),
    capabilities: z.array(z.enum(['review_briefs', 'author_standards', 'sign_letters', 'decide_promotions'])),
  }),
});

/**
 * `ListLevels` (16 sync, system and staff only): the batch form of `GetLevel`, so a caller that holds many
 * practitioners — 16's `quality.cohort_fairness`, which needs a `level:` cohort — reads their levels in one query
 * instead of one round trip each, or dropping the cohort. One row per practitioner that has a current level in
 * scope; a practitioner with none is simply absent, as in `profile.GetCohortAttributes`. Pseudonymous: a level and
 * a field, never a name. `capabilities` is left to `GetLevel`, which answers for one person in their own context.
 */
export const ListLevels = queryDescriptor({
  name: 'record.ListLevels',
  input: z.object({ practitionerIds: z.array(uuid).max(5000), fieldId: uuid.optional() }),
  output: z.array(z.object({
    practitionerId: uuid,
    /** The level in `fieldId` when one was asked for, else null. */
    field: z.object({ fieldId: uuid, levelCode: levelCodeSchema, rank: z.number().int(), since: instant }).nullable(),
    byField: z.array(z.object({ fieldId: uuid, levelCode: levelCodeSchema, rank: z.number().int(), since: instant })),
    /** Highest level across fields (the practitioner's headline level, 19 §2.2). */
    headline: z.object({ levelCode: levelCodeSchema, rank: z.number().int() }).nullable(),
  })),
});

export const GetRecordSummary = queryDescriptor({
  name: 'record.GetRecordSummary',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    levels: z.array(z.object({ fieldId: uuid, levelCode: z.string(), levelRank: z.number().int() })),
    engagements: z.array(z.object({ fieldId: uuid.nullable(), completed: z.number().int() })),
    reviewN: z.number().int(),
    agreementBps: z.number().int().nullable(),
    challengesUpheld: z.number().int(),
    challengesReversed: z.number().int(),
    qualifications: z.number().int(),
  }).nullable(),
});

export const promotionQueueItemSchema = z.object({
  applicationId: uuid,
  practitionerId: uuid,
  fieldId: uuid,
  targetLevelCode: levelCodeSchema,
  status: z.string(),
  submittedAt: instant,
  decisionDueOn: day.nullable(),
  assignedDeciderUserId: uuid.nullable(),
  calibrationRoundId: uuid.nullable(),
  criteriaSnapshot: z.array(criterionResultSchema),
  lockVersion: z.number().int(),
});

export const ListPromotionQueue = queryDescriptor({
  name: 'record.ListPromotionQueue',
  input: z.object({ scope: z.enum(['mine', 'all']).default('mine') }),
  output: z.array(promotionQueueItemSchema),
});

export const GetPromotionApplication = queryDescriptor({
  name: 'record.GetPromotionApplication',
  input: z.object({ applicationId: uuid }),
  output: promotionQueueItemSchema.extend({ outcome: z.string().nullable(), declineReasons: z.array(z.record(z.string(), z.unknown())).nullable(), decidedAt: instant.nullable() }),
});

export const ExportPractitionerData = queryDescriptor({
  name: 'record.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ parts: z.record(z.string(), z.unknown()) }),
});

export const recordDescriptionViewSchema = z.object({
  descriptionId: uuid,
  engagementId: uuid,
  versionNo: z.number().int(),
  kind: z.enum(['sector_default', 'client_description']),
  status: z.enum(['proposed', 'approved', 'declined', 'lapsed', 'superseded']),
  title: z.string(),
  sectorLabel: z.string(),
  scopeNote: z.string().nullable(),
  namedCreditAllowed: z.boolean(),
  clientDisplayName: z.string().nullable(),
  approvalDueOn: day.nullable(),
  lockVersion: z.number().int(),
});

export const ListRecordDescriptions = queryDescriptor({
  name: 'record.ListRecordDescriptions',
  input: z.object({ labOrgId: uuid, engagementIds: z.array(uuid).max(200).optional() }),
  output: z.array(recordDescriptionViewSchema),
});

export const ListLevelCriteriaVersions = queryDescriptor({
  name: 'record.ListLevelCriteriaVersions',
  input: z.object({}),
  output: z.array(z.object({ criteriaVersionId: uuid, levelCode: levelCodeSchema, versionNo: z.number().int(), status: z.enum(['draft', 'published', 'superseded']), decisionMode: z.string(), requiresCalibration: z.boolean(), deciderRule: z.string().nullable(), criteria: z.unknown(), payStepKey: z.string().nullable(), effectiveFrom: instant.nullable(), updatedAt: instant })),
});
