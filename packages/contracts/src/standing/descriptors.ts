/**
 * Typed query descriptors for module 18 (33 §2.4 step 1; 18 §5.2), hand-written beside the generated names. Other
 * modules and the web app call Standing queries through these (`ctx.query(GetActiveRestrictions, tx, input)`);
 * Standing registers the implementations (`defineQuery(descriptor, …)` in `modules/standing/src/queries/`).
 */
import { instantSchema, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const id = z.string().min(1);
const instant = instantSchema;
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);

// ---- Reason codes and Decision Records ----------------------------------------------------------------------

export const reasonCodeSchema = z.object({
  id: uuid,
  family: z.string(),
  code: z.string(),
  /** `FAMILY/code`, the value `RecordDecision` takes. */
  reasonCode: z.string(),
  practitionerLabelKey: z.string().nullable(),
  description: z.string(),
  requiredEvidenceTypes: z.array(z.string()),
  minEvidenceCount: z.number().int(),
  excludedSoleEvidenceSources: z.array(z.string()),
  standaloneBanned: z.boolean(),
  allowedScopes: z.array(z.string()),
  defaultCommitments: z.array(z.string()),
  inFlightPolicy: z.enum(['finish_and_pay', 'return_and_pay']).nullable(),
});

/** `ListReasonCodes` (18 §5.2): codes of the published taxonomy version; `version` is null while none is published. */
export const ListReasonCodes = queryDescriptor({
  name: 'standing.ListReasonCodes',
  input: z.object({ family: z.string().regex(/^[A-Z][A-Z0-9-]{1,31}$/).optional() }),
  output: z.object({
    version: z.object({ versionNo: z.number().int(), effectiveFrom: instant }).nullable(),
    codes: z.array(reasonCodeSchema),
  }),
});

export const decisionEvidenceSchema = z.object({
  evidenceItemId: id,
  position: z.number().int(),
  visible: z.boolean(),
  redactionReasonCode: z.string().nullable(),
  source: z.string().nullable(),
  mediaKind: z.string().nullable(),
  contentSha256: sha.nullable(),
});

export const decisionRecordCardSchema = z.object({
  decisionRecordId: id,
  ref: z.string(),
  action: z.string(),
  producerModule: z.string(),
  reasonCode: z.string(),
  reasonCodeVersionNo: z.number().int(),
  actorKind: z.string(),
  /** Role at decision time; names are not part of the card (D-40: role and level always, names per audience). */
  actorRole: z.string().nullable(),
  hasSecondApprover: z.boolean(),
  secondApproverRole: z.string().nullable(),
  subject: z.object({ type: z.string(), id: uuid }),
  case: z.object({ type: z.string(), id: uuid }).nullable(),
  commitments: z.array(z.string()),
  reviewRoute: z.object({ type: z.string(), slaCode: z.string() }).nullable(),
  reversesDrRef: z.string().nullable(),
  reversalKind: z.string().nullable(),
  reversedBy: z.array(z.object({ ref: z.string(), reversalKind: z.string() })),
  authorisedByDrRef: z.string().nullable(),
  recordedAt: instant,
  /** Staff only; null for other audiences or once erased under the retention policy. */
  reasoning: z.string().nullable(),
  reasoningErased: z.boolean(),
  snapshotSha256: sha.nullable(),
  /**
   * The practitioner-visible snapshot: what the practitioner was actually told at the time, rendered from the
   * snapshot template and hashed into `snapshotSha256` (18 §4.2). The A-25 appeal page shows it beside the
   * reasoning, so a reviewer reads the notice the practitioner read. Null when the decision carried no snapshot or
   * the text has been erased under the retention policy; unlike `reasoning` it is not staff-only.
   */
  snapshotText: z.string().nullable(),
  evidence: z.array(decisionEvidenceSchema),
  /** Staff and jobs only (null for the practitioner's card). */
  chain: z.object({ chainDay: civilDate, chainSeq: z.number().int(), rowSha256: sha, dayStatus: z.string().nullable() }).nullable(),
});
export type DecisionRecordCard = z.infer<typeof decisionRecordCardSchema>;

/** `GetDecisionRecord` (18 §5.2): the DR card of every ops decision page and E-40/E-41/E-43, by id or `DR-…` ref. */
export const GetDecisionRecord = queryDescriptor({
  name: 'standing.GetDecisionRecord',
  input: z.object({ decisionRecord: id }),
  output: decisionRecordCardSchema.nullable(),
});

/** `GetDecisionTrail` (18 §5.2): DRs for an object (or case) in time order, merged with the readable audit rows. */
export const GetDecisionTrail = queryDescriptor({
  name: 'standing.GetDecisionTrail',
  input: z.union([
    z.object({ subject: z.object({ type: z.string().min(1), id }) }),
    z.object({ case: z.object({ type: z.string().min(1), id }) }),
  ]),
  output: z.object({
    entries: z.array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('decision'), at: instant, ref: z.string(), action: z.string(), reasonCode: z.string(), actorKind: z.string(), actorRole: z.string().nullable(), reversesDrRef: z.string().nullable() }),
        z.object({ kind: z.literal('audit'), at: instant, action: z.string(), objectType: z.string(), actorKind: z.string() }),
      ]),
    ),
  }),
});

/** `ListRecentDecisions` (18 §5.2, 35 R-035, R-109): counts by action and producer, and the latest refs; no texts. */
export const ListRecentDecisions = queryDescriptor({
  name: 'standing.ListRecentDecisions',
  input: z.object({ sinceDays: z.number().int().min(1).max(90).default(7), limit: z.number().int().min(1).max(100).default(20) }),
  output: z.object({
    counts: z.array(z.object({ action: z.string(), producerModule: z.string(), count: z.number().int() })),
    recent: z.array(z.object({ ref: z.string(), action: z.string(), producerModule: z.string(), commitments: z.array(z.string()), recordedAt: instant })),
  }),
});

/** `VerifyChainDay` (18 §5.2, 35 R-115(c)): a sealed day, its anchors and the latest verification. */
export const VerifyChainDay = queryDescriptor({
  name: 'standing.VerifyChainDay',
  input: z.object({ chainDay: civilDate }),
  output: z.object({
    day: z
      .object({ chainDay: civilDate, drCount: z.number().int(), lastRowSha256: sha, prevDayRootSha256: sha, dayRootSha256: sha, status: z.string(), sealedAt: instant })
      .nullable(),
    anchors: z.array(z.object({ provider: z.string(), attemptNo: z.number().int(), status: z.string(), receiptSha256: sha.nullable(), providerTime: instant.nullable(), failureReason: z.string().nullable(), recordedAt: instant })),
    latestVerification: z.object({ runKind: z.string(), result: z.string(), firstBadDrId: z.string().nullable(), checkedRows: z.number().int(), recordedAt: instant }).nullable(),
  }),
});

/** `GetConflictRules()` (18 §4.4 step 0, 35 R-085): the pure exclusion rules; no case data. */
export const GetConflictRules = queryDescriptor({
  name: 'standing.GetConflictRules',
  input: z.object({}),
  output: z.object({ rules: z.array(z.object({ rule: z.string(), source: z.string(), appliesTo: z.array(z.string()) })) }),
});

// ---- Standing status and restrictions ------------------------------------------------------------------------------

export const STANDING_STATES = ['good_standing', 'notice', 'review', 'restricted'] as const;

export const standingStatusSchema = z.object({
  practitionerId: uuid,
  status: z.enum(STANDING_STATES),
  accessMode: z.enum(['full', 'limited_shell']),
  activeScopes: z.array(z.string()),
  openAccountReviewCount: z.number().int(),
  openAppealCount: z.number().int(),
  activeNoticeCount: z.number().int(),
  nextNoticeEndOn: civilDate.nullable(),
  mostUrgent: z.object({ type: z.enum(['account_review', 'appeal', 'ending_notice']), id: uuid }).nullable(),
  computedAt: instant.nullable(),
});
export type StandingStatusView = z.infer<typeof standingStatusSchema>;

/** `GetStandingStatus` (18 §5.2): E-15 tile, every app page banner, the limited-access shell (10). Own, staff, system. */
export const GetStandingStatus = queryDescriptor({
  name: 'standing.GetStandingStatus',
  input: z.object({ practitionerId: id.optional() }),
  output: standingStatusSchema,
});

export const activeRestrictionSchema = z.object({
  restrictionId: uuid, scope: z.enum(['engagement', 'new_briefs', 'referee', 'account']), engagementId: uuid.nullable(), fieldId: uuid.nullable(),
  kind: z.enum(['interim', 'final', 'protective']), inFlightPolicy: z.enum(['finish_and_pay', 'return_and_pay']), effectiveFrom: instant, reviewOn: civilDate,
});

/** `GetActiveRestrictions(practitioner_id)` (18 §5.2; 35 R-096): read in 15's reservation transaction, both directions. */
export const GetActiveRestrictions = queryDescriptor({
  name: 'standing.GetActiveRestrictions',
  input: z.object({ practitionerId: id }),
  output: z.array(activeRestrictionSchema),
});

/** A-21 "Restrictions active" tab (staff variant of GetActiveRestrictions): every active restriction, review date first. */
export const ListActiveRestrictions = queryDescriptor({
  name: 'standing.ListActiveRestrictions',
  input: z.object({ limit: z.number().int().min(1).max(500).default(200) }),
  output: z.array(activeRestrictionSchema.extend({ practitionerId: uuid, accountReviewId: uuid, accountReviewRef: z.string().nullable(), reasonCode: z.string() })),
});

// ---- Practitioner pages (E-39 to E-43) -------------------------------------------------------------------------------

export const timelineNodeSchema = z.object({ node: z.enum(['notice', 'reasons', 'review', 'paid']), date: z.string().nullable(), state: z.enum(['done', 'current', 'upcoming']) });

const evidenceView = z.object({
  evidenceItemId: id, position: z.number().int(), visible: z.boolean(), redactionReasonCode: z.string().nullable(),
  mediaKind: z.string().nullable(), source: z.string().nullable(), description: z.string().nullable(),
});

const messageView = z.object({
  id: uuid, kind: z.string(), authorKind: z.string(), visibility: z.enum(['practitioner_visible', 'internal']), at: instant, body: z.string().nullable(),
  addressedTo: z.string().nullable(), dueAt: instant.nullable(), inReplyToId: uuid.nullable(), extensionBusinessDays: z.number().int().nullable(), answered: z.boolean(),
});

const appealSummary = z.object({ appealId: id, ref: z.string(), status: z.string(), origin: z.string(), reviewLevel: z.number().int(), submittedAt: instant, decisionDueAt: instant, isLate: z.boolean() });

/** `GetStandingCentre` (18 §5.2; E-39): status hero, open items (account reviews first), history. */
export const GetStandingCentre = queryDescriptor({
  name: 'standing.GetStandingCentre',
  input: z.object({ historyLimit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    status: standingStatusSchema,
    openItems: z.array(z.object({
      type: z.enum(['account_review', 'appeal', 'ending_notice']), id: id, ref: z.string().nullable(), category: z.string().nullable(), openedAt: instant,
      nextDate: z.string().nullable(), nextDateKind: z.enum(['respond_by', 'decision_due', 'end_on']).nullable(), timeline: z.array(timelineNodeSchema), link: z.string(),
    })),
    history: z.array(z.object({ occurredAt: instant, eventType: z.string(), outcomeCode: z.string().nullable(), drRef: z.string().nullable(), link: z.string(), facts: z.record(z.string(), z.unknown()) })),
    /** Sections read from other modules that could not be read now (the page says "unavailable"). */
    unavailable: z.array(z.enum(['pay', 'rights', 'advocate', 'ledger', 'challenges', 'pay_queries', 'ending_notices'])),
  }),
});

export const accountReviewViewSchema = z.object({
  accountReviewId: id, ref: z.string(), kind: z.enum(['review', 'information_request']), category: z.string(), status: z.string(),
  openedAt: instant, openedByRole: z.string(), respondByAt: instant, decisionPromisedOn: civilDate, isPastWindow: z.boolean(),
  acceptedFindingAt: instant.nullable(), outcome: z.string().nullable(), decidedAt: instant.nullable(), openedDrRef: z.string().nullable(),
  timeline: z.array(timelineNodeSchema),
  restrictions: z.array(z.object({ restrictionId: id, scope: z.string(), kind: z.string(), status: z.string(), effectiveFrom: instant, reviewOn: civilDate, inFlightPolicy: z.string() })),
  reasons: z.array(z.object({
    position: z.number().int(), reasonCode: z.string(), labelKey: z.string().nullable(), sentence: z.string().nullable(), clauseRef: z.string(),
    method: z.string().nullable(), resolutionHint: z.string().nullable(), affectsRecord: z.boolean(), evidence: z.array(evidenceView),
  })),
  linkedHoldCount: z.number().int(),
  pausesNewRecordSharing: z.boolean(),
  appeal: appealSummary.nullable(),
  decidedAppealId: id.nullable(),
  thread: z.array(messageView),
});
export type AccountReviewView = z.infer<typeof accountReviewViewSchema>;

/** `GetAccountReview` (18 §5.2; E-41, S-28): the owner sees visible citations only; staff (not excluded) see all. */
export const GetAccountReview = queryDescriptor({
  name: 'standing.GetAccountReview',
  input: z.object({ accountReviewId: id }),
  output: accountReviewViewSchema.nullable(),
});

/** `GetReviewableDecision` (18 §5.2; E-42 entry from E-40, E-14, E-32, E-38): the practitioner's own DR and its route. */
export const GetReviewableDecision = queryDescriptor({
  name: 'standing.GetReviewableDecision',
  input: z.object({ decisionRecordId: id }),
  output: z.object({
    decisionRecordId: id, ref: z.string(), action: z.string(), reasonCode: z.string(), recordedAt: instant, actorRole: z.string().nullable(),
    snapshotText: z.string().nullable(), reviewRoute: z.object({ type: z.string(), slaCode: z.string() }).nullable(),
    appealSubjectType: z.string().nullable(), openAppeal: appealSummary.nullable(),
  }).nullable(),
});

/** `GetAppealDraft` (18 §5.2; E-42): reasons to answer, the saved draft, limits, who reads it and by when. */
export const GetAppealDraft = queryDescriptor({
  name: 'standing.GetAppealDraft',
  input: z.object({ subject: z.object({ type: z.enum(['account_review', 'decision']), id }), reviewLevel: z.union([z.literal(1), z.literal(2)]).default(1) }),
  output: z.object({
    subjectKey: z.string(), subjectRef: z.string().nullable(), reasons: z.array(z.object({ position: z.number().int(), reasonCode: z.string(), labelKey: z.string().nullable(), sentence: z.string().nullable() })),
    draft: z.object({ step: z.number().int(), content: z.record(z.string(), z.unknown()), revision: z.number().int(), savedAt: instant }).nullable(),
    limits: z.object({ maxChars: z.number().int(), maxAttachments: z.number().int(), maxFileBytes: z.number().int() }).nullable(),
    isLate: z.boolean(), respondByAt: instant.nullable(), decisionDueIfSentNow: instant.nullable(),
    existingAppeal: appealSummary.nullable(), parentAppealId: id.nullable(),
  }).nullable(),
});

export const decisionViewSchema = z.object({
  appealId: id, ref: z.string(), reviewLevel: z.number().int(), outcome: z.enum(['upheld', 'partly_upheld', 'overturned']), grounds: z.string(), decidedAt: instant,
  decidedByRole: z.string().nullable(), drRef: z.string().nullable(), reasoning: z.string().nullable(), nextSteps: z.string().nullable(),
  findings: z.array(z.object({ position: z.number().int(), finding: z.enum(['upheld', 'not_upheld']), reasoning: z.string().nullable(), reasonCode: z.string().nullable(), reasonSentence: z.string().nullable() })),
  remedies: z.array(z.object({ effectType: z.string(), direction: z.string(), status: z.string() })),
  feedbackGiven: z.boolean(),
});

/** `GetAppealOutcome` (18 §5.2; E-43, S-28.4): published decisions only; both when a further review revised the first. */
export const GetAppealOutcome = queryDescriptor({
  name: 'standing.GetAppealOutcome',
  input: z.object({ subjectKey: id }),
  output: z.object({
    subjectKey: z.string(), subjectRef: z.string().nullable(), decisions: z.array(decisionViewSchema),
    restrictions: z.array(z.object({ scope: z.string(), kind: z.string(), status: z.string() })), furtherReviewAvailable: z.boolean(), timeline: z.array(timelineNodeSchema),
  }).nullable(),
});

// ---- Ops pages (A-21, A-22, A-24, A-25) -----------------------------------------------------------------------------

/** `GetAppealsQueue` (18 §5.2; A-24, A-01): rows within grant scope; excluded appeals appear as existence and rule only. */
export const GetAppealsQueue = queryDescriptor({
  name: 'standing.GetAppealsQueue',
  input: z.object({ filter: z.enum(['all', 'mine', 'unassigned', 'at_risk', 'escalated']).default('all') }),
  output: z.object({
    counts: z.object({ open: z.number().int(), unassigned: z.number().int(), atRisk: z.number().int(), breached: z.number().int(), escalated: z.number().int(), failedRemedies: z.number().int() }),
    rows: z.array(z.object({
      appealId: id, ref: z.string(), subjectType: z.string(), reviewLevel: z.number().int(), origin: z.string(), status: z.string(), submittedAt: instant, decisionDueAt: instant,
      clockState: z.enum(['on_track', 'at_risk', 'breached']), heldAmountMinor: z.string().nullable(), heldCurrency: z.string().nullable(), assignedToMe: z.boolean(), assigned: z.boolean(),
      requiresFieldQualification: z.boolean(),
    })),
    excluded: z.array(z.object({ caseType: z.string(), caseId: uuid, rule: z.string(), sourceRef: z.string().nullable() })),
    failedRemedies: z.array(z.object({ remedyId: id, effectType: z.string(), targetModule: z.string(), dueOn: civilDate.nullable(), lockVersion: z.number().int() })),
  }),
});

/** `GetAppealCase` (18 §5.2; A-25): the assigned reviewer or the lead; never an excluded user. */
export const GetAppealCase = queryDescriptor({
  name: 'standing.GetAppealCase',
  input: z.object({ appealId: id }),
  output: z.object({
    appeal: appealSummary.extend({ subjectType: z.string(), assignedToMe: z.boolean(), requiresFieldQualification: z.boolean(), statement: z.string().nullable(), lateReason: z.string().nullable(), wantsCall: z.boolean() }),
    original: decisionRecordCardSchema.nullable(),
    review: accountReviewViewSchema.nullable(),
    responses: z.array(z.object({ position: z.number().int(), stance: z.string(), text: z.string().nullable() })),
    attachments: z.array(z.object({ kind: z.string(), evidenceItemId: id.nullable(), recordType: z.string().nullable(), recordId: uuid.nullable(), captured: z.boolean() })),
    exclusions: z.array(z.object({ userId: uuid, rule: z.string() })),
    draft: z.object({ outcome: z.string().nullable(), grounds: z.string().nullable(), reasoning: z.string().nullable(), nextSteps: z.string().nullable(), lockVersion: z.number().int(), findings: z.array(z.object({ position: z.number().int(), finding: z.string(), reasoning: z.string().nullable() })) }).nullable(),
    published: z.boolean(),
    autoRemedies: z.record(z.string(), z.array(z.object({ effectType: z.string(), targetRefType: z.string().nullable(), targetRefId: z.string().nullable() }))),
  }).nullable(),
});

/** `GetEvidenceItem` (18 §5.2): metadata; the short-lived file URL comes from 26's IssueSignedUrl when wired. */
export const GetEvidenceItem = queryDescriptor({
  name: 'standing.GetEvidenceItem',
  input: z.object({ evidenceItemId: id }),
  output: z.object({ evidenceItemId: id, mediaKind: z.string(), source: z.string(), capturedAt: instant, contentSha256: sha, description: z.string().nullable(), fileId: uuid, signedUrl: z.string().nullable() }).nullable(),
});

/**
 * The cases 18 records conflict exclusions for (18 §4.4; `challenge` is 16's, 16 §4.2; `application` and
 * `qualification_attempt` are 12's, 12 §4.1). The list is mirrored as data in `standing.conflict_case_types`,
 * which also names the staff permissions that may read a case type's exclusion set and carries the foreign key
 * `standing.conflict_exclusions.case_type` references — a new case type is one registry row, not an edit to a
 * check constraint 18 owns (the 35 R-112 pattern, as for `reason_code_families` and `decision_subject_types`).
 *
 * `application` and `qualification_attempt` were missing until 11 October 2026, and because the conflict check
 * fails closed in the caller, their absence refused every human decision of module 12 — `DraftVettingDecision`,
 * `DecideApplication`, `ApproveVettingDecision`, `RequestMoreInformation`, `AssignApplication`,
 * `ConfirmCapacityWaitlist` and `IssueQualificationResult` — with `dependency`: no application could be decided
 * and no qualification result issued. The call failed 18's own **input** validation, before any data was read.
 */
export const CONFLICT_CASE_TYPES = ['account_review', 'appeal', 'promotion_application', 'ts_case', 'challenge', 'application', 'qualification_attempt'] as const;
export type ConflictCaseType = (typeof CONFLICT_CASE_TYPES)[number];

/**
 * `GetConflictExclusions(caseType, caseId)` (35 R-085, R-070): 12, 16, 17, 24 (fails closed in the caller when
 * unavailable).
 *
 * Staff read the whole set when they hold one of the case type's registered read permissions
 * (`standing.conflict_case_types.read_permissions`). A **practitioner** caller gets only the rows that exclude
 * themselves — 12's Referee grader issues a qualification result as a practitioner actor
 * (`vetting.IssueQualificationResult`), and all it may ask is "am I excluded from this case"; the other names on
 * a case are staff-scoped (18 §4.4 step 4, principle 4).
 */
export const GetConflictExclusions = queryDescriptor({
  name: 'standing.GetConflictExclusions',
  input: z.object({ caseType: z.enum(CONFLICT_CASE_TYPES), caseId: id }),
  output: z.array(z.object({ userId: uuid, rule: z.string(), sourceRefType: z.string().nullable(), sourceRefId: uuid.nullable() })),
});

/** `GetEvidenceVisibility` (35 R-109; A-22): each cited item's practitioner visibility and redaction reason. */
export const GetEvidenceVisibility = queryDescriptor({
  name: 'standing.GetEvidenceVisibility',
  input: z.object({ accountReviewId: id }),
  output: z.array(z.object({ reasonPosition: z.number().int(), evidenceItemId: id, visible: z.boolean(), redactionReasonCode: z.string().nullable() })),
});

/** `ExportPractitionerData(practitioner_id)` (10 exporter registry, 34 §9.4, 35 R-125). */
export const ExportPractitionerData = queryDescriptor({
  name: 'standing.ExportPractitionerData',
  input: z.object({ practitionerId: id }),
  output: z.object({ module: z.literal('standing'), parts: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) }),
});
