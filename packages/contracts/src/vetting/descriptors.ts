/**
 * Typed query descriptors for module 12 (33 §2.4 step 1), hand-written beside the generated names. Other modules
 * and the web app call vetting queries through these (`ctx.query(GetApplicationStatus, tx, input)`); vetting
 * registers the implementations (`defineQuery(descriptor, …)` in `modules/vetting/src/queries/`). Field names are
 * camelCase; IDs are database UUIDs; civil dates `YYYY-MM-DD`; instants ISO UTC; money in minor units as strings.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string();
const money = z.object({ minor: z.string().regex(/^\d+$/), currency: z.string().length(3), unit: z.literal('hour') });

export const STEP_KIND_VALUES = ['profile', 'credentials', 'availability', 'identity', 'work_authorisation', 'phone', 'background_check', 'qualification', 'screening_conversation', 'decision'] as const;
export const STEP_STATUS_VALUES = ['locked', 'not_started', 'in_progress', 'waiting_on_us', 'needs_attention', 'done', 'not_required'] as const;
export const APPLICATION_STATUS_VALUES = ['in_progress', 'under_review', 'information_requested', 'decided', 'withdrawn'] as const;
export const OUTCOME_VALUES = ['admit', 'waitlist', 'decline', 'need_info'] as const;
export const ELIGIBILITY_VALUES = ['eligible', 'not_yet', 'not_possible'] as const;
export const ELIGIBILITY_REASON_VALUES = ['no_entity', 'no_payout_rail', 'classification_review', 'sanctions'] as const;
export const ELIGIBILITY_SOURCES = ['m13', 's11', 'e08', 'e01'] as const;

const target = z.object({ targetType: z.enum(['engagement', 'panel']), engagementId: uuid.nullable(), panelId: uuid.nullable() });

export const ChecklistStepView = z.object({
  stepId: uuid.nullable(),
  kind: z.enum(STEP_KIND_VALUES),
  groupKey: z.enum(['profile', 'verification', 'qualification', 'decision']),
  requirement: z.enum(['required', 'optional', 'client_required']),
  status: z.enum(STEP_STATUS_VALUES),
  lockReasonKey: z.string().nullable(),
  isPaid: z.boolean(),
  payRate: money.nullable(),
  estimateMinSeconds: z.number().int().positive(),
  estimateMaxSeconds: z.number().int().positive(),
  subjectId: uuid.nullable(),
  subjectName: z.string().nullable(),
  reusedDoneAt: instant.nullable(),
  doneAt: instant.nullable(),
  waitingDetailKey: z.string().nullable(),
  c1ThresholdSeconds: z.number().int().nonnegative(),
});
export type ChecklistStepView = z.infer<typeof ChecklistStepView>;

/** `GetApplyCard` (E-01, M-05, E-16): public; no personal data. */
export const GetApplyCard = queryDescriptor({
  name: 'vetting.GetApplyCard',
  input: target,
  output: z.object({
    target: target.extend({ fieldId: uuid.nullable(), title: z.string().nullable() }),
    status: z.enum(['open', 'closed', 'unavailable']),
    closedOn: date.nullable(),
    steps: z.array(ChecklistStepView),
    c1ThresholdSeconds: z.number().int().nullable(),
    decisionWindowBusinessDays: z.number().int().nullable(),
    agreementVersionId: uuid.nullable(),
    alreadyAppliedRef: z.string().nullable(),
  }),
});

/** `GetPendingApplicationIntent` (11 sync, `CreatePractitioner`): system only. */
export const GetPendingApplicationIntent = queryDescriptor({
  name: 'vetting.GetPendingApplicationIntent',
  input: z.object({ emailSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z
    .object({ intentId: uuid, displayName: z.string(), linkedinUrl: z.string().nullable(), registryUrl: z.string().nullable(), targetType: z.enum(['engagement', 'panel']), engagementId: uuid.nullable(), panelId: uuid.nullable() })
    .nullable(),
});

export const DecisionView = z.object({
  decisionId: uuid,
  outcome: z.enum(OUTCOME_VALUES),
  reasonCode: z.string(),
  bandCode: z.string().nullable(),
  bandLabel: z.string().nullable(),
  whatWouldChange: z.string().nullable(),
  decidedByRoleLabel: z.string(),
  reviewRoute: z.enum(['appeal', 'challenge', 'none']).nullable(),
  reviewDeadlineOn: date.nullable(),
  reapplyAvailableOn: date.nullable(),
  decisionRecordId: uuid,
  cause: z.enum(['initial', 'appeal_outcome', 'result_revision']),
  issuedAt: instant,
});

/** `GetApplicationStatus` (E-05, E-39, S-25 facts): owner or system. */
export const GetApplicationStatus = queryDescriptor({
  name: 'vetting.GetApplicationStatus',
  input: z.object({ applicationId: uuid }),
  output: z
    .object({
      applicationId: uuid,
      ref: z.string(),
      practitionerId: uuid,
      targetType: z.enum(['engagement', 'panel']),
      engagementId: uuid.nullable(),
      panelId: uuid,
      fieldId: uuid,
      fieldLabel: z.string().nullable(),
      targetTitle: z.string().nullable(),
      status: z.enum(APPLICATION_STATUS_VALUES),
      blockedReason: z.enum(['jurisdiction', 'credential_unverifiable', 'ts_hold']).nullable(),
      decisionDueOn: date.nullable(),
      isOverdue: z.boolean(),
      isPaused: z.boolean(),
      completedAt: instant.nullable(),
      withdrawnAt: instant.nullable(),
      createdAt: instant,
      steps: z.array(ChecklistStepView),
      progress: z.object({ done: z.number().int(), total: z.number().int(), remainingMinSeconds: z.number().int(), remainingMaxSeconds: z.number().int() }),
      nextStepKind: z.enum(STEP_KIND_VALUES).nullable(),
      timeline: z.array(z.object({ kind: z.string(), stepKind: z.string().nullable(), occurredAt: instant })),
      currentDecision: DecisionView.nullable(),
      informationRequest: z.object({ itemKind: z.string(), label: z.string(), detail: z.string().nullable(), respondBy: date.nullable() }).nullable(),
      membership: z.enum(['admitted', 'waitlisted']).nullable(),
      qualificationAttemptId: uuid.nullable(),
    })
    .nullable(),
});

/** `ListApplications` (E-05 list, E-15 tile): owner. */
export const ListApplications = queryDescriptor({
  name: 'vetting.ListApplications',
  input: z.object({}),
  output: z.array(
    z.object({
      applicationId: uuid,
      ref: z.string(),
      targetType: z.enum(['engagement', 'panel']),
      fieldLabel: z.string().nullable(),
      targetTitle: z.string().nullable(),
      status: z.enum(APPLICATION_STATUS_VALUES),
      nextStepKind: z.enum(STEP_KIND_VALUES).nullable(),
      decisionDueOn: date.nullable(),
      isOverdue: z.boolean(),
      createdAt: instant,
      outcome: z.enum(OUTCOME_VALUES).nullable(),
    }),
  ),
});

export const QualificationSummary = z.object({
  qualificationId: uuid,
  slug: z.string(),
  name: z.string(),
  fieldId: uuid,
  fieldLabel: z.string().nullable(),
  status: z.enum(['active', 'retired']),
  versionId: uuid.nullable(),
  format: z.enum(['written', 'conversation']).nullable(),
  description: z.string().nullable(),
  briefCount: z.number().int().nullable(),
  estimateMinSeconds: z.number().int().nullable(),
  estimateMaxSeconds: z.number().int().nullable(),
  payRate: money.nullable(),
  maxAttempts: z.number().int().nullable(),
  usedByEngagements: z.number().int().nonnegative(),
});

/** `ListQualifications` (E-11; 19 sync; public subset when anonymous). */
export const ListQualifications = queryDescriptor({
  name: 'vetting.ListQualifications',
  input: z.object({ fieldId: uuid.optional() }),
  output: z.object({
    available: z.array(QualificationSummary),
    requiredForApplications: z.array(z.object({ qualificationId: uuid, applicationId: uuid, applicationRef: z.string() })),
    attempts: z.array(
      z.object({
        attemptId: uuid,
        qualificationId: uuid,
        status: z.enum(['in_progress', 'submitted', 'graded', 'result_issued', 'expired', 'withdrawn']),
        startedAt: instant,
        resumeBy: instant,
        resultDueOn: date.nullable(),
        outcome: z.enum(['qualified', 'not_qualified']).nullable(),
        bandCode: z.string().nullable(),
        bandLabel: z.string().nullable(),
        retakeAvailableOn: date.nullable(),
        validUntil: date.nullable(),
        attemptsUsed: z.number().int(),
      }),
    ),
  }),
});

/** `GetQualification` (E-11, E-12 intro): public, published version only. */
export const GetQualification = queryDescriptor({
  name: 'vetting.GetQualification',
  input: z.object({ qualificationId: uuid }),
  output: QualificationSummary.extend({
    aiToolsPolicy: z.enum(['not_allowed', 'allowed_disclosed']).nullable(),
    proctoring: z.enum(['none', 'client_required_disclosed']).nullable(),
    resumeWindowDays: z.number().int().nullable(),
    cooloffDays: z.number().int().nullable(),
    thresholdBandCode: z.string().nullable(),
    thresholdBandLabel: z.string().nullable(),
    bands: z.array(z.object({ code: z.string(), label: z.string(), rank: z.number().int() })),
    criteria: z.array(z.object({ key: z.string(), label: z.string() })),
    standardVersionId: uuid.nullable(),
  }).nullable(),
});

/** `GetQualificationRunSpec` (15 sync, `IssueQualificationBriefs`; 35 R-070). */
export const GetQualificationRunSpec = queryDescriptor({
  name: 'vetting.GetQualificationRunSpec',
  input: z.object({ attemptId: uuid }),
  output: z
    .object({
      attemptId: uuid,
      status: z.enum(['in_progress', 'submitted', 'graded', 'result_issued', 'expired', 'withdrawn']),
      practitionerId: uuid,
      qualificationId: uuid,
      qualificationVersionId: uuid,
      fieldId: uuid,
      itemPoolId: uuid,
      itemSetRef: uuid.nullable(),
      labOrgId: uuid.nullable(),
      briefCount: z.number().int(),
      briefTypeIds: z.array(uuid),
      standardVersionId: uuid.nullable(),
      rateCardId: uuid,
      estimateMinSeconds: z.number().int(),
      estimateMaxSeconds: z.number().int(),
      resumeBy: instant,
      aiToolsPolicy: z.enum(['not_allowed', 'allowed_disclosed']),
      proctoring: z.enum(['none', 'client_required_disclosed']),
    })
    .nullable(),
});

export const CriterionResultView = z.object({
  key: z.string(),
  label: z.string(),
  bandCode: z.string(),
  bandLabel: z.string().nullable(),
  reason: z.string().nullable(),
  evidenceSubmissionId: uuid.nullable(),
  evidenceAnchor: z.record(z.string(), z.unknown()).nullable(),
  clauseId: uuid.nullable(),
});

/** `GetQualificationResult` (E-14, E-28, S-25; 14, 16, 19, 22 sync; staff scoped). */
export const GetQualificationResult = queryDescriptor({
  name: 'vetting.GetQualificationResult',
  input: z.object({ attemptId: uuid.optional(), resultId: uuid.optional() }),
  output: z
    .object({
      attemptId: uuid,
      qualificationId: uuid,
      qualificationName: z.string(),
      fieldId: uuid,
      panelId: uuid.nullable(),
      applicationId: uuid.nullable(),
      attemptStatus: z.enum(['in_progress', 'submitted', 'graded', 'result_issued', 'expired', 'withdrawn']),
      resultDueOn: date.nullable(),
      isOverdue: z.boolean(),
      result: z
        .object({
          resultId: uuid,
          outcome: z.enum(['qualified', 'not_qualified']),
          bandCode: z.string(),
          bandLabel: z.string().nullable(),
          thresholdBandCode: z.string(),
          thresholdBandLabel: z.string().nullable(),
          bands: z.array(z.object({ code: z.string(), label: z.string(), rank: z.number().int() })),
          summary: z.string().nullable(),
          isPartiallyGraded: z.boolean(),
          decidedByRoleLabel: z.string(),
          decisionRecordId: uuid,
          cause: z.enum(['initial', 'challenge_outcome', 'appeal_outcome']),
          supersedesResultId: uuid.nullable(),
          challengeDeadlineOn: date,
          retakeAvailableOn: date.nullable(),
          validUntil: date.nullable(),
          issuedAt: instant,
          criteria: z.array(CriterionResultView),
        })
        .nullable(),
      decision: DecisionView.nullable(),
    })
    .nullable(),
});

/** `GetResultIssueForm` (W-05 result step, A-02): the assigned grader or field-scoped staff. */
export const GetResultIssueForm = queryDescriptor({
  name: 'vetting.GetResultIssueForm',
  input: z.object({ attemptId: uuid }),
  output: z
    .object({
      attemptId: uuid,
      status: z.enum(['in_progress', 'submitted', 'graded', 'result_issued', 'expired', 'withdrawn']),
      qualificationName: z.string(),
      versionNo: z.number().int(),
      aggregationMethod: z.enum(['median_per_criterion_min_overall', 'weighted_mean_band']),
      thresholdBandCode: z.string(),
      proposedBandCode: z.string().nullable(),
      proposedPerCriterion: z.record(z.string(), z.string()),
      bands: z.array(z.object({ code: z.string(), label: z.string(), rank: z.number().int() })),
      criteria: z.array(z.object({ key: z.string(), label: z.string(), clauseIds: z.array(uuid) })),
      briefs: z.array(z.object({ briefId: uuid, submissionId: uuid.nullable(), status: z.enum(['graded', 'excluded']), criterionBands: z.record(z.string(), z.string()).nullable() })),
      excludedBriefCount: z.number().int(),
      graderId: uuid.nullable(),
    })
    .nullable(),
});

export const QueueRow = z.object({
  applicationId: uuid,
  ref: z.string(),
  pseudonym: z.string().nullable(),
  fieldId: uuid,
  fieldLabel: z.string().nullable(),
  targetType: z.enum(['engagement', 'panel']),
  targetTitle: z.string().nullable(),
  status: z.enum(APPLICATION_STATUS_VALUES),
  stepsDone: z.number().int(),
  stepsTotal: z.number().int(),
  blockedReason: z.string().nullable(),
  bandCode: z.string().nullable(),
  bandLabel: z.string().nullable(),
  daysInQueue: z.number().int(),
  decisionDueOn: date.nullable(),
  isOverdue: z.boolean(),
  isPaused: z.boolean(),
  pauseDecisionRecordIds: z.array(uuid),
  assignedTo: uuid.nullable(),
  hasAiSummary: z.boolean(),
  draftOrigin: z.string().nullable(),
  draftId: uuid.nullable(),
});

/** `GetApplicantQueue` (A-02): staff `applications:read`, field-scoped. */
export const GetApplicantQueue = queryDescriptor({
  name: 'vetting.GetApplicantQueue',
  input: z.object({ fieldId: uuid.optional(), status: z.enum(['ready', 'waiting_applicant', 'in_progress', 'decided_recently', 'all']).default('ready'), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    rows: z.array(QueueRow),
    counts: z.object({ ready: z.number().int(), waitingApplicant: z.number().int(), inProgress: z.number().int(), decidedRecently: z.number().int() }),
    demand: z.array(z.object({ panelId: uuid, fieldLabel: z.string().nullable(), intakeStatus: z.enum(['open', 'waitlist_only', 'closed']).nullable(), placesRemaining: z.number().int().nullable(), asOf: instant.nullable(), available: z.boolean() })),
    capacityDrafts: z.array(z.object({ draftId: uuid, applicationId: uuid, ref: z.string(), bandCode: z.string().nullable(), whatWouldChange: z.string().nullable() })),
    resultsToIssue: z.array(z.object({ attemptId: uuid, qualificationName: z.string(), proposedBandCode: z.string().nullable(), graderId: uuid.nullable(), submittedAt: instant.nullable() })),
  }),
});

/** `GetApplicantCase` (A-03): staff, field-scoped; transcript with `screening:read`. */
export const GetApplicantCase = queryDescriptor({
  name: 'vetting.GetApplicantCase',
  input: z.object({ applicationId: uuid }),
  output: z
    .object({
      application: QueueRow.extend({ practitionerId: uuid, engagementId: uuid.nullable(), panelId: uuid, createdAt: instant, completedAt: instant.nullable(), lockVersion: z.number().int() }),
      steps: z.array(ChecklistStepView),
      profile: z.record(z.string(), z.unknown()).nullable(),
      credentials: z.array(z.object({ label: z.string(), status: z.string(), method: z.string().nullable(), verifiedOn: z.string().nullable() })).nullable(),
      results: z.array(
        z.object({
          attemptId: uuid,
          qualificationName: z.string(),
          attemptStatus: z.string(),
          outcome: z.enum(['qualified', 'not_qualified']).nullable(),
          bandCode: z.string().nullable(),
          bandLabel: z.string().nullable(),
          thresholdBandCode: z.string().nullable(),
          criteria: z.array(CriterionResultView),
          estimateMinSeconds: z.number().int().nullable(),
          estimateMaxSeconds: z.number().int().nullable(),
        }),
      ),
      screening: z
        .object({ conversationId: uuid, format: z.string(), status: z.string(), transcriptAvailable: z.boolean(), recordingDeleteOn: date.nullable(), recordingDeleted: z.boolean(), flaggedReason: z.string().nullable() })
        .nullable(),
      aiSummary: z
        .object({ summaryId: uuid, status: z.enum(['queued', 'generating', 'ready', 'failed', 'superseded']), model: z.string().nullable(), generatedAt: instant.nullable(), claims: z.array(z.object({ text: z.string(), evidenceRefs: z.array(z.object({ type: z.string(), id: z.string() })) })) })
        .nullable(),
      aiAssistEnabled: z.boolean(),
      conflict: z.object({ checked: z.boolean(), excludedSelf: z.boolean() }),
      notes: z.array(z.object({ noteId: uuid, authorId: uuid, body: z.string(), createdAt: instant })),
      draft: z
        .object({
          draftId: uuid,
          origin: z.string(),
          outcome: z.enum(OUTCOME_VALUES),
          reasonCode: z.string().nullable(),
          reasoning: z.string().nullable(),
          whatWouldChange: z.string().nullable(),
          bandCode: z.string().nullable(),
          status: z.enum(['drafting', 'awaiting_second_review', 'issued', 'discarded', 'superseded']),
          requiresSecondReview: z.boolean(),
          preparedBy: uuid.nullable(),
          previewSnapshotSha256: z.string().nullable(),
          preview: z.object({ subject: z.string(), text: z.string(), templateVersionId: z.string() }).nullable(),
          checklist: z.array(z.object({ key: z.string(), ok: z.boolean() })),
          capacity: z.object({ intakeStatus: z.string(), placesRemaining: z.number().int(), asOf: z.string() }).nullable(),
          lockVersion: z.number().int(),
        })
        .nullable(),
      reasonCodes: z.record(z.enum(OUTCOME_VALUES), z.array(z.string())),
      currentBandCode: z.string().nullable(),
      missingEvidence: z.array(z.string()),
      decisions: z.array(DecisionView.extend({ decidedBy: uuid, secondApproverId: uuid.nullable(), reasoning: z.string().nullable() })),
      capacity: z.object({ intakeStatus: z.string(), placesRemaining: z.number().int(), asOf: z.string() }).nullable(),
    })
    .nullable(),
});

/** `GetVettingQueueCounts` (25 `GetOpsHome`, A-01): staff. */
export const GetVettingQueueCounts = queryDescriptor({
  name: 'vetting.GetVettingQueueCounts',
  input: z.object({}),
  output: z.array(z.object({ queue: z.enum(['applicants', 'results_to_issue', 'second_reviews', 'information_pauses']), count: z.number().int(), oldestAt: instant.nullable(), breached: z.number().int() })),
});

/** `GetScreeningConversation` (E-13, v1): owner or the assigned interviewer. */
export const GetScreeningConversation = queryDescriptor({
  name: 'vetting.GetScreeningConversation',
  input: z.object({ attemptId: uuid }),
  output: z
    .object({
      attemptId: uuid,
      attemptStatus: z.string(),
      qualificationName: z.string(),
      estimateMinSeconds: z.number().int(),
      estimateMaxSeconds: z.number().int(),
      payRate: money.nullable(),
      formatsAvailable: z.array(z.enum(['live_person', 'ai_assisted', 'written'])),
      bookingLink: z.string().nullable(),
      conversation: z
        .object({ conversationId: uuid, format: z.enum(['live_person', 'ai_assisted', 'written']), status: z.enum(['booked', 'ready', 'in_progress', 'interrupted', 'completed', 'cancelled', 'flagged']), scheduledAt: instant.nullable(), currentQuestionNo: z.number().int(), accommodationRequested: z.boolean(), recordingDeleteOn: date.nullable(), lockVersion: z.number().int() })
        .nullable(),
      resultDueOn: date.nullable(),
    })
    .nullable(),
});

export const EligibilityAnswerView = z.object({
  countryCode: z.string().length(2),
  regionCode: z.string().nullable(),
  listed: z.boolean(),
  eligibility: z.enum(ELIGIBILITY_VALUES),
  reasonCategory: z.enum(ELIGIBILITY_REASON_VALUES).nullable(),
  expectedOn: date.nullable(),
  waitlistAllowed: z.boolean(),
  publicNoteKey: z.string().nullable(),
  versionNo: z.number().int().nullable(),
});

/** `CheckEligibility` (M-13, S-11, E-08, E-01; 11, 13, 14 sync): public. */
export const CheckEligibility = queryDescriptor({
  name: 'vetting.CheckEligibility',
  input: z.object({ countryCode: z.string().regex(/^[A-Z]{2}$/), regionCode: z.string().regex(/^[A-Z]{2}-[A-Z0-9]{1,3}$/).nullable().default(null), source: z.enum(ELIGIBILITY_SOURCES).optional() }),
  output: EligibilityAnswerView,
});

/** `ListJurisdictionEligibility` (M-13): public; current rows grouped by status. */
export const ListJurisdictionEligibility = queryDescriptor({
  name: 'vetting.ListJurisdictionEligibility',
  input: z.object({}),
  output: z.object({
    eligible: z.array(EligibilityAnswerView.extend({ countryName: z.string().nullable() })),
    notYet: z.array(EligibilityAnswerView.extend({ countryName: z.string().nullable() })),
    notPossible: z.array(EligibilityAnswerView.extend({ countryName: z.string().nullable() })),
    countries: z.array(z.object({ code: z.string().length(2), name: z.string() })),
  }),
});

/** `ExportPractitionerData` (10 `DataExportWorkflow`, 34 §9.4, 35 R-125): system. */
export const ExportPractitionerData = queryDescriptor({
  name: 'vetting.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    module: z.literal('vetting'),
    parts: z.object({
      applications: z.array(z.record(z.string(), z.unknown())),
      steps: z.array(z.record(z.string(), z.unknown())),
      events: z.array(z.record(z.string(), z.unknown())),
      decisions: z.array(z.record(z.string(), z.unknown())),
      attempts: z.array(z.record(z.string(), z.unknown())),
      grades: z.array(z.record(z.string(), z.unknown())),
      results: z.array(z.record(z.string(), z.unknown())),
      aiSummaries: z.array(z.record(z.string(), z.unknown())),
      screening: z.array(z.record(z.string(), z.unknown())),
    }),
  }),
});

export const vettingQueryDescriptors = [
  GetApplyCard, GetPendingApplicationIntent, GetApplicationStatus, ListApplications, ListQualifications, GetQualification, GetQualificationRunSpec,
  GetQualificationResult, GetResultIssueForm, GetApplicantQueue, GetApplicantCase, GetVettingQueueCounts, GetScreeningConversation, CheckEligibility,
  ListJurisdictionEligibility, ExportPractitionerData,
] as const;
