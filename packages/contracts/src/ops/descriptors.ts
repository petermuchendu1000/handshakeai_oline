/**
 * Typed query descriptors for module 25 (25 §5.2), hand-written beside the generated names. Other modules and the web
 * app call Ops queries through these (`ctx.query(GetExposureAllowance, tx, input)`); module 25 registers the
 * implementations (`modules/ops/src/queries/`). Outputs name only what the pages and callers need; personal data is
 * masked (pseudonymous ids) unless a field says otherwise.
 */
import { instantSchema, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const instant = instantSchema;
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/);
const claimability = z.enum(['not_claimable', 'claimable', 'claimed', 'revoked']);
const queueState = z.enum(['open', 'at_risk', 'breached', 'done']);
const severity = z.enum(['low', 'medium', 'high', 'critical']);
/** An upstream read that may be unavailable (A-01 "Unavailable since hh:mm, figures not shown rather than estimated"). */
const upstream = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion('available', [z.object({ available: z.literal(true), value }), z.object({ available: z.literal(false), since: instant })]);

// ---- A-01 ---------------------------------------------------------------------------------------------------

export const queueSummarySchema = z.object({
  queueKey: z.string(),
  labelKey: z.string(),
  pageId: z.string(),
  route: z.string().nullable(),
  open: z.number().int(),
  mine: z.number().int(),
  unassigned: z.number().int(),
  dueToday: z.number().int(),
  atRisk: z.number().int(),
  breached: z.number().int(),
  oldestOpenedAt: instant.nullable(),
  medianDecisionSeconds7d: z.number().int().nullable(),
  claimedPublicly: z.boolean(),
  lastDoneAt: instant.nullable(),
});

export const queueItemSchema = z.object({
  id: uuid,
  queueKey: z.string(),
  clockId: uuid,
  slaCode: z.string(),
  subjectType: z.string(),
  subjectId: uuid,
  subjectRef: z.string().nullable(),
  subjectPseudonym: z.string().nullable(),
  state: queueState,
  openedAt: instant,
  dueAt: instant,
  paused: z.boolean(),
  assignedToMe: z.boolean(),
  unassigned: z.boolean(),
  breachedAt: instant.nullable(),
  breachExplained: z.boolean(),
  claimedPublicly: z.boolean(),
  route: z.string().nullable(),
});
export type QueueItemView = z.infer<typeof queueItemSchema>;

export const healthTileSchema = z.object({
  metricKey: z.string(),
  name: z.string(),
  valueKind: z.string().nullable(),
  commitmentIds: z.array(z.string()),
  state: z.string(),
  value: z.string().nullable(),
  target: z.string().nullable(),
  n: z.number().int().nullable(),
  asOf: z.string().nullable(),
  meetsTarget: z.boolean().nullable(),
});

export const GetOpsHome = queryDescriptor({
  name: 'ops.GetOpsHome',
  input: z.object({}),
  output: z.object({
    asOf: instant,
    tiles: upstream(z.array(healthTileSchema)),
    queues: z.array(queueSummarySchema),
    breachesNeedingExplanation: z.array(queueItemSchema),
    next: queueItemSchema.nullable(),
    incomingLoad: upstream(z.array(z.object({ queue: z.string(), count: z.number().int(), oldestAt: instant.nullable(), breached: z.number().int() }))),
    upcoming: upstream(z.array(z.object({ kind: z.string(), at: instant, ref: z.string().nullable() }))),
    recentDecisions: upstream(z.object({
      counts: z.array(z.object({ action: z.string(), producerModule: z.string(), count: z.number().int() })),
      recent: z.array(z.object({ ref: z.string(), action: z.string(), producerModule: z.string(), commitments: z.array(z.string()), recordedAt: instant })),
    })),
    welfareOpen: z.object({ open: z.number().int(), oldestOpenedAt: instant.nullable() }).nullable(),
    commitments: z.array(z.object({ code, claimability })),
    isLead: z.boolean(),
    openSamples: z.array(z.object({ sampleId: uuid, drawnAt: instant, items: z.array(z.object({ itemId: uuid, decisionRecordId: uuid, verdict: z.string().nullable() })) })),
  }),
});

export const ListQueueItems = queryDescriptor({
  name: 'ops.ListQueueItems',
  input: z.object({ queueKey: z.string().min(1), state: z.enum(['at_risk', 'breached', 'open', 'all']).default('all'), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(queueItemSchema),
});

export const GetNextQueueItem = queryDescriptor({
  name: 'ops.GetNextQueueItem',
  input: z.object({}),
  output: queueItemSchema.nullable(),
});

// ---- A-21 / A-22 ---------------------------------------------------------------------------------------------

export const signalRowSchema = z.object({
  id: uuid,
  sourceKind: z.enum(['rule', 'report', 'staff', 'module_event']),
  ruleKey: z.string().nullable(),
  ruleVersion: z.number().int().nullable(),
  signalType: z.string(),
  severity,
  subjectPractitionerId: uuid,
  subjectPseudonym: z.string(),
  labOrgId: uuid.nullable(),
  status: z.enum(['new', 'triaged_to_case', 'dismissed', 'merged']),
  caseId: uuid.nullable(),
  relatedSignals: z.number().int(),
  detectedAt: instant,
  reportTextMasked: z.boolean(),
  reportText: z.string().nullable(),
});

export const caseRowSchema = z.object({
  id: uuid,
  ref: z.string(),
  caseType: z.string(),
  stage: z.string(),
  subjectPractitionerId: uuid,
  subjectPseudonym: z.string(),
  labOrgId: uuid.nullable(),
  assignedToMe: z.boolean(),
  assigned: z.boolean(),
  practitionerInformed: z.boolean(),
  payHeld: z.boolean(),
  accountRequestStatus: z.string(),
  accountResponseDueAt: instant.nullable(),
  openedAt: instant,
  closedAt: instant.nullable(),
  outcome: z.string().nullable(),
});

export const lockRowSchema = z.object({
  id: uuid,
  subjectPseudonym: z.string(),
  practitionerId: uuid,
  trigger: z.enum(['self_report', 'staff_confirmed_takeover']),
  status: z.enum(['active', 'confirmed', 'released']),
  appliedAt: instant,
  appliedByMe: z.boolean(),
  reviewDueAt: instant.nullable(),
  notified: z.boolean(),
  recoveryRequirements: z.array(z.string()),
});

export const ListSignalsAndCases = queryDescriptor({
  name: 'ops.ListSignalsAndCases',
  input: z.object({ limit: z.number().int().min(1).max(200).default(100) }),
  output: z.object({
    signals: z.array(signalRowSchema),
    openCases: z.array(caseRowSchema),
    closedCases: z.array(caseRowSchema),
    restrictions: upstream(z.array(z.object({ restrictionId: z.string(), scope: z.string(), kind: z.string(), reviewOn: z.string().nullable(), caseRef: z.string().nullable() }))),
    locks: z.array(lockRowSchema),
    rules: z.array(z.object({ id: uuid, ruleKey: z.string(), versionNo: z.number().int(), status: z.string(), signalType: z.string(), detectorKind: z.string(), inputs: z.array(z.string()), evaluationMode: z.string() })),
  }),
});

export const evidenceRowSchema = z.object({
  evidenceItemId: uuid,
  findingId: uuid.nullable(),
  role: z.string(),
  isDetectorOutput: z.boolean(),
  isPractitionerVisible: z.boolean(),
  redactionReasonCode: z.string().nullable(),
  linkedAt: instant,
});

export const findingRowSchema = z.object({
  id: uuid,
  findingNo: z.number().int(),
  category: z.string(),
  ruleRefKind: z.string().nullable(),
  ruleRef: z.string().nullable(),
  statement: z.string().nullable(),
  withdrawn: z.boolean(),
  recordedAt: instant,
  evidenceCount: z.number().int(),
  nonRuleOutputEvidenceCount: z.number().int(),
});

export const proposalRowSchema = z.object({
  id: uuid,
  versionNo: z.number().int(),
  status: z.string(),
  scope: z.string(),
  engagementId: uuid.nullable(),
  isInterim: z.boolean(),
  reviewOn: civilDate,
  reasonCode: z.string(),
  reasoning: z.string().nullable(),
  payEffect: z.string(),
  holdIds: z.array(uuid),
  evidenceItemIds: z.array(uuid),
  previewChecklist: z.record(z.string(), z.boolean()),
  proposedByMe: z.boolean(),
  proposedAt: instant.nullable(),
  approvedAt: instant.nullable(),
  decisionDrId: uuid.nullable(),
  restrictionId: uuid.nullable(),
  accountReviewId: uuid.nullable(),
});

export const fraudFindingRowSchema = z.object({
  id: uuid,
  status: z.string(),
  amountMinor: z.string(),
  currency: z.string(),
  payLineCount: z.number().int(),
  standardOfProof: z.string().nullable(),
  proposedByMe: z.boolean(),
  proposedAt: instant,
  approvedAt: instant.nullable(),
  approverRole: z.string().nullable(),
  drId: uuid.nullable(),
  reversedAt: instant.nullable(),
});

export const GetCase = queryDescriptor({
  name: 'ops.GetCase',
  input: z.object({ caseId: uuid }),
  output: z
    .object({
      header: caseRowSchema.extend({ caseGroupId: uuid.nullable(), origin: z.string(), originRef: z.string().nullable(), accountReviewId: uuid.nullable(), assigneeIsMe: z.boolean() }),
      exclusions: upstream(z.array(z.object({ excludedUserId: uuid, rule: z.string(), isMe: z.boolean() }))),
      signals: z.array(signalRowSchema.extend({ isIndependent: z.boolean() })),
      findings: z.array(findingRowSchema),
      evidence: z.array(evidenceRowSchema),
      proposals: z.array(proposalRowSchema),
      fraudFindings: z.array(fraudFindingRowSchema),
      priorCases: z.array(z.object({ id: uuid, ref: z.string(), caseType: z.string(), outcome: z.string().nullable(), closedAt: instant.nullable() })),
      guards: z.object({ canPropose: z.boolean(), missing: z.array(z.string()) }),
      viewer: z.object({ excluded: z.boolean(), canApprove: z.boolean(), isAppealsReviewer: z.boolean() }),
    })
    .nullable(),
});

export const GetProposalPreview = queryDescriptor({
  name: 'ops.GetProposalPreview',
  input: z.object({ proposalId: uuid }),
  output: z.object({
    proposalId: uuid,
    preview: upstream(z.object({ templateVersionId: uuid, subject: z.string().nullable(), textBody: z.string(), bodySha256: z.string() })),
    checklist: z.record(z.string(), z.boolean()),
    bannedTerms: z.array(z.string()),
    appealSlaBusinessDays: z.number().int().nullable(),
  }),
});

// ---- Protective locks ----------------------------------------------------------------------------------------

export const GetProtectiveLockStatus = queryDescriptor({
  name: 'ops.GetProtectiveLockStatus',
  input: z.object({ practitionerId: uuid.optional() }),
  output: z
    .object({
      lockId: uuid,
      status: z.enum(['active', 'confirmed', 'released']),
      appliedAt: instant,
      reviewDueAt: instant.nullable(),
      recoveryRequirements: z.array(z.string()),
      releasedAt: instant.nullable(),
    })
    .nullable(),
});

// ---- Protected Assignments (E-56, W-01, 15) -----------------------------------------------------------------

export const protectedCategorySchema = z.object({ categoryKey: z.string(), labelKey: z.string(), descriptionKey: z.string(), severity: z.enum(['moderate', 'high', 'severe']), requiredTrainingModuleKey: z.string().nullable() });

export const GetProtectedSettings = queryDescriptor({
  name: 'ops.GetProtectedSettings',
  input: z.object({}),
  output: z.object({
    categories: z.array(protectedCategorySchema),
    consent: z
      .object({ versionNo: z.number().int(), status: z.enum(['opted_in', 'stepped_away']), categories: z.array(z.string()), personalDailyCapSeconds: z.number().int().nullable(), personalWeeklyCapSeconds: z.number().int().nullable(), warnBeforeEach: z.boolean(), recordedAt: instant })
      .nullable(),
    defaults: z.object({ dailyCapSeconds: z.number().int().nullable(), weeklyCapSeconds: z.number().int().nullable(), counsellingSessionsOffered: z.number().int().nullable(), welfareAckHours: z.number().int().nullable() }),
    exposure: z.object({ todaySeconds: z.number().int(), weekSeconds: z.number().int(), weekStartsOn: civilDate, resetOn: civilDate, dailyCapReached: z.boolean(), weeklyCapReached: z.boolean() }),
    eligibility: z.object({ eligible: z.boolean(), reason: z.enum(['ok', 'no_categories', 'caps_not_set', 'training_required']), missingTrainingKeys: z.array(z.string()) }),
    welfareRequests: z.array(z.object({ id: uuid, ref: z.string(), kind: z.string(), status: z.string(), openedAt: instant })),
    referrals: z.array(z.object({ id: uuid, welfareRequestId: uuid, status: z.string(), sessionsOffered: z.number().int(), attendanceAttestedAt: instant.nullable(), mode: z.string() })),
  }),
});

export const GetExposureAllowance = queryDescriptor({
  name: 'ops.GetExposureAllowance',
  input: z.object({ practitionerId: uuid, engagementId: uuid, categoryKeys: z.array(z.string()).min(1), inFlightEstimateMaxSeconds: z.number().int().nonnegative(), localDay: civilDate.optional() }),
  output: z.object({
    allowed: z.boolean(),
    reason: z.enum(['ok', 'not_opted_in', 'category_not_consented', 'daily_cap', 'weekly_cap']),
    remainingDailySeconds: z.number().int(),
    remainingWeeklySeconds: z.number().int(),
    warnBeforeEach: z.boolean(),
    resetAt: civilDate,
  }),
  errors: ['OPS.PARAMETER_NOT_SET'],
});

// ---- A-23 --------------------------------------------------------------------------------------------------------

export const GetWelfareOverview = queryDescriptor({
  name: 'ops.GetWelfareOverview',
  input: z.object({}),
  output: z.object({
    individual: z.boolean(),
    requests: z.array(z.object({ id: uuid, ref: z.string(), kind: z.string(), sourcePageId: z.string(), status: z.string(), subjectPseudonym: z.string(), openedAt: instant, acknowledgedAt: instant.nullable(), clockId: uuid, dueAt: instant.nullable(), hasMessage: z.boolean(), referral: z.object({ id: uuid, status: z.string(), mode: z.string() }).nullable() })),
    exposureByProject: z.array(z.object({ labOrgId: uuid, engagementId: uuid, practitionerCount: z.number().int(), exposureSeconds: z.number().int() })),
    overrides: z.array(z.object({ id: uuid, engagementId: uuid, categoryKey: z.string().nullable(), dailyCapSeconds: z.number().int().nullable(), weeklyCapSeconds: z.number().int().nullable(), status: z.string(), effectiveFrom: instant, proposedByMe: z.boolean() })),
    audits: z.array(z.object({ periodStartOn: civilDate, periodEndOn: civilDate, result: z.string(), steppedAwayN: z.number().int(), comparisonN: z.number().int() })),
    smallN: z.number().int(),
  }),
});

// ---- A-27 --------------------------------------------------------------------------------------------------------

export const gateCheckSchema = z.object({ condition: z.string(), passes: z.boolean(), detail: z.string().nullable() });

export const registerRowSchema = z.object({
  code,
  nameKey: z.string(),
  phase: z.string(),
  ownerFunction: z.string(),
  hasOwner: z.boolean(),
  ownerIsMe: z.boolean(),
  versionNo: z.number().int().nullable(),
  versionStatus: z.string().nullable(),
  enforcingPages: z.array(z.string()),
  controls: z.object({ total: z.number().int(), passing: z.number().int(), failing: z.number().int() }),
  signoffs: z.object({ ops: z.boolean(), legal: z.boolean(), finance: z.boolean() }),
  claimability,
  claimedOnPages: z.number().int(),
  lastBreachAt: instant.nullable(),
  requiresTwoPerson: z.boolean(),
});

export const GetCommitmentRegister = queryDescriptor({
  name: 'ops.GetCommitmentRegister',
  input: z.object({}),
  output: z.array(registerRowSchema),
});

export const GetCommitmentDetail = queryDescriptor({
  name: 'ops.GetCommitmentDetail',
  input: z.object({ code }),
  output: z
    .object({
      row: registerRowSchema,
      commitmentId: uuid,
      versions: z.array(z.object({ id: uuid, versionNo: z.number().int(), status: z.string(), policySha256: z.string(), metricKeys: z.array(z.string()), parameterKeys: z.array(z.string()), effectiveAt: instant.nullable() })),
      parameters: z.array(z.object({ id: uuid, paramKey: z.string(), versionNo: z.number().int(), value: z.unknown(), valueType: z.string(), status: z.string(), isWeakening: z.boolean(), effectiveFrom: instant, proposedAt: instant, approvedAt: instant.nullable(), decisionRef: z.string().nullable(), proposedByMe: z.boolean() })),
      controls: z.array(z.object({ id: uuid, controlKey: z.string(), testName: z.string(), enforcingModule: z.string(), probeKind: z.string(), twoPersonRuleKey: z.string().nullable(), isRequiredForClaim: z.boolean(), latest: z.array(z.object({ environment: z.string(), outcome: z.string(), runAt: instant, commitSha: z.string() })) })),
      signoffs: z.array(z.object({ function: z.enum(['ops', 'legal', 'finance']), action: z.enum(['sign', 'withdraw']), versionNo: z.number().int(), signerIsMe: z.boolean(), recordedAt: instant, valid: z.boolean() })),
      statusEvents: z.array(z.object({ fromStatus: z.string(), toStatus: z.string(), eventKind: z.string(), recordedAt: instant, causeRef: z.string().nullable() })),
      claims: z.array(z.object({ copyGateKey: z.string(), pageIds: z.array(z.string()), isLiveVariant: z.boolean(), observedAt: instant })),
      gate: z.array(gateCheckSchema),
    })
    .nullable(),
});

export const GetCommitmentStatus = queryDescriptor({
  name: 'ops.GetCommitmentStatus',
  input: z.object({ code: code.optional() }),
  output: z.array(z.object({ code, claimability, asOf: instant })),
});

export const GetCommitmentParameter = queryDescriptor({
  name: 'ops.GetCommitmentParameter',
  input: z.object({ key: z.string().regex(/^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$/), at: instant.optional() }),
  output: z.object({ key: z.string(), parameterId: uuid, value: z.unknown(), valueType: z.string(), unitKey: z.string().nullable(), versionNo: z.number().int(), effectiveFrom: instant }),
  errors: ['OPS.PARAMETER_NOT_SET', 'OPS.PARAMETER_NOT_PUBLIC'],
});

export const GetSignalInputCatalogue = queryDescriptor({
  name: 'ops.GetSignalInputCatalogue',
  input: z.object({}),
  output: z.array(z.object({ inputKey: z.string(), descriptionKey: z.string(), c9Class: z.enum(['allowed', 'disclosure_required', 'forbidden']), disclosedOnM11Version: z.string().nullable(), sourceModule: z.string().nullable(), decisionRef: z.string().nullable() })),
});

export const ListSeparationOfDutiesRules = queryDescriptor({
  name: 'ops.ListSeparationOfDutiesRules',
  input: z.object({}),
  output: z.object({
    version: z.number().int(),
    rules: z.array(z.object({ key: z.string(), actions: z.array(z.string()), actorRoles: z.array(z.string()), approverRoles: z.array(z.string()), twoPerson: z.boolean(), differentTeam: z.string(), fieldGate: z.string(), commitments: z.array(z.string()), eligibleApprovers: z.number().int().nullable(), minimum: z.number().int().nullable() })),
  }),
});

export const GetModerationLog = queryDescriptor({
  name: 'ops.GetModerationLog',
  input: z.object({}),
  output: z.object({
    entries: z.array(z.object({ id: uuid, action: z.string(), rule: z.string().nullable(), publicSummaryKey: z.string(), publishedAt: instant })),
    queue: z.array(z.object({ id: uuid, floorPostId: uuid, ruleCited: z.string(), status: z.string(), openedAt: instant })).nullable(),
  }),
});

// ---- Exporter (10's registry, 35 R-124, R-125) ---------------------------------------------------------------------

export const ExportPractitionerData = queryDescriptor({
  name: 'ops.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    module: z.literal('ops'),
    parts: z.object({
      welfareRequests: z.array(z.object({ ref: z.string(), kind: z.string(), status: z.string(), sourcePageId: z.string(), message: z.string().nullable(), openedAt: instant, closedAt: instant.nullable() })),
      counsellingReferrals: z.array(z.object({ status: z.string(), mode: z.string(), sessionsOffered: z.number().int(), referredAt: instant, attendanceAttestedAt: instant.nullable() })),
      protectedConsents: z.array(z.object({ versionNo: z.number().int(), action: z.string(), status: z.string(), categories: z.array(z.string()), personalDailyCapSeconds: z.number().int().nullable(), personalWeeklyCapSeconds: z.number().int().nullable(), warnBeforeEach: z.boolean(), sourcePageId: z.string(), recordedAt: instant })),
      exposureEntries: z.array(z.object({ exposureOn: civilDate, focusedSeconds: z.number().int(), categoryKeys: z.array(z.string()), isCorrection: z.boolean() })),
      exposureCounters: z.array(z.object({ exposureOn: civilDate, exposureSeconds: z.number().int(), sessionCount: z.number().int() })),
      protectiveLocks: z.array(z.object({ status: z.string(), trigger: z.string(), appliedAt: instant, releasedAt: instant.nullable(), recoveryRequirements: z.array(z.string()) })),
    }),
  }),
});

export const opsQueryDescriptors = [
  GetOpsHome, ListQueueItems, GetNextQueueItem, ListSignalsAndCases, GetCase, GetProposalPreview, GetProtectiveLockStatus,
  GetProtectedSettings, GetExposureAllowance, GetWelfareOverview, GetCommitmentRegister, GetCommitmentDetail, GetCommitmentStatus,
  GetCommitmentParameter, GetSignalInputCatalogue, ListSeparationOfDutiesRules, GetModerationLog, ExportPractitionerData,
] as const;
