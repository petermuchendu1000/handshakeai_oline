/**
 * Typed query descriptors for module 15 (15 §5.2; 33 §2.4 step 1), hand-written beside the generated names. Other
 * modules and the web app call Work queries through these (`ctx.query(GetBriefWorkspace, tx, input)`); Work registers
 * the implementations (`defineQuery(descriptor, …)` in `modules/work/src/queries/`).
 *
 * Lab-facing shapes never carry `practitioner_id` or per-person time (X10, D-07, C20); practitioner-facing shapes
 * carry the practitioner's own data only (RLS owner policies).
 */
import { instantSchema, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const instant = instantSchema;
const seconds = z.number().int().nonnegative();
const minor = z.string().regex(/^(0|[1-9][0-9]*)$/);

export const WORK_BRIEF_STATUSES = ['reserved', 'in_progress', 'submitted', 'in_review', 'rework_requested', 'accepted', 'not_accepted', 'skipped', 'set_aside', 'returned', 'voided'] as const;
export const WORK_PURPOSES = ['production', 'qualification', 'calibration', 'ceiling', 'realism', 'gold_check'] as const;
export const WORK_METER_STATES = ['running', 'paused', 'held', 'unfocused', 'suspended', 'stopped'] as const;
export const WORK_REPORT_CATEGORIES = ['broken_content', 'identical_or_empty', 'unclear_standard', 'outside_field_or_conflict', 'harmful_content', 'personal_data', 'technical', 'accessibility', 'other'] as const;
export const WORK_REPORT_ROUTES = ['delivery_lead', 'standards_author', 'welfare', 'support', 'security'] as const;
export const WORK_CORRECTION_STATUSES = ['pending', 'auto_accepted', 'accepted', 'rejected', 'withdrawn'] as const;

const rate = z.object({ amountMinor: minor, unit: z.enum(['hour', 'brief', 'item', 'review', 'module']), currency: z.string().regex(/^[A-Z]{3}$/) });
const estimate = z.object({ minSeconds: z.number().int().positive(), maxSeconds: z.number().int().positive() });

const correction = z.object({
  correctionId: uuid,
  status: z.enum(WORK_CORRECTION_STATUSES),
  loggedSeconds: seconds,
  requestedSeconds: seconds,
  deltaSeconds: z.number().int(),
  reason: z.string(),
  decisionReason: z.string().nullable(),
  decisionRecordId: uuid.nullable(),
  reviewDueAt: instant.nullable(),
  decidedAt: instant.nullable(),
  requestedAt: instant,
});

const gap = z.object({ from: instant, to: instant.nullable(), unfilledSeconds: seconds, openedBy: z.string(), cause: z.string().nullable() });

const sessionView = z.object({
  sessionId: uuid,
  seq: z.number().int().positive(),
  status: z.enum(['open', 'closed']),
  meterState: z.enum(WORK_METER_STATES),
  leadTabId: uuid.nullable(),
  countingSince: instant.nullable(),
  loggedSeconds: seconds,
  addedSeconds: seconds,
  outageCreditSeconds: seconds,
  heldSeconds: seconds,
  pausedSeconds: seconds,
  latestGap: gap.nullable(),
});

/** `GetBriefWorkspace` (W-01–W-04, E-12): the facts the workspace renders, with JavaScript off. Owner only. */
export const GetBriefWorkspace = queryDescriptor({
  name: 'work.GetBriefWorkspace',
  input: z.object({ briefId: uuid }),
  output: z.object({
    brief: z.object({
      briefId: uuid,
      ref: z.string(),
      status: z.enum(WORK_BRIEF_STATUSES),
      purpose: z.enum(WORK_PURPOSES),
      role: z.enum(['author', 'ceiling_rater']),
      engagementId: uuid.nullable(),
      labOrgId: uuid.nullable(),
      qualificationAttemptId: uuid.nullable(),
      calibrationRoundId: uuid.nullable(),
      itemId: uuid,
      briefTypeCode: z.string(),
      briefTypeLabelKey: z.string(),
      briefTypeVersion: z.string(),
      rendererKey: z.string(),
      standardVersionId: uuid,
      estimate,
      rate,
      capSeconds: seconds.nullable(),
      protectedCategory: z.string().nullable(),
      contentNoteKey: z.string().nullable(),
      reservedUntil: instant,
      reservationFrozenAt: instant.nullable(),
      reworkRound: z.number().int().nonnegative(),
      challengeState: z.enum(['none', 'open', 'decided']),
      returnedAt: instant.nullable(),
      returnCause: z.string().nullable(),
      voidedAt: instant.nullable(),
      voidCause: z.string().nullable(),
      withdrawnReason: z.string().nullable(),
      isLateOffline: z.boolean(),
      currentSubmissionId: uuid.nullable(),
      firstOpenedAt: instant.nullable(),
      orderSeed: z.number().int().nonnegative(),
    }),
    config: z.object({
      configVersionId: uuid,
      config: z.record(z.string(), z.unknown()),
      mobileOk: z.boolean(),
      requiresAttestation: z.boolean(),
      allowDeviceCache: z.boolean(),
      idleHoldMinutes: z.number().int().positive().nullable(),
    }),
    content: z.object({ state: z.enum(['available', 'deleted', 'unavailable']), manifest: z.record(z.string(), z.unknown()).nullable() }),
    draft: z
      .object({
        draftRev: z.number().int().nonnegative(),
        leaseTabId: uuid.nullable(),
        leaseSeenAt: instant.nullable(),
        uiState: z.record(z.string(), z.unknown()),
        answers: z.array(z.object({ questionKey: z.string(), value: z.unknown(), rev: z.number().int().nonnegative(), savedAt: instant, lastWriterTabId: uuid.nullable() })),
      })
      .nullable(),
    /** The submitted answers when the brief has a current submission (read-only states, rework seed). */
    submittedAnswers: z.record(z.string(), z.unknown()).nullable(),
    session: sessionView.nullable(),
    reports: z.array(z.object({ reportId: uuid, ref: z.string(), category: z.enum(WORK_REPORT_CATEGORIES), status: z.enum(['sent', 'acknowledged', 'resolved']), resolution: z.string().nullable() })),
    params: z.object({
      autosaveDebounceMs: seconds,
      autosaveDirtyIntervalSeconds: seconds,
      heartbeatIntervalSeconds: seconds,
      idleHoldMinutes: seconds,
      draftLeaseTtlSeconds: seconds,
      reservationWarningMinutes: seconds,
      offlineDetectSeconds: seconds,
      maxAnswerBytes: seconds,
      deviceDraftTtlDays: seconds,
    }),
  }),
  errors: ['WORK.NOT_FOUND'],
});

/** `GetSubmissionConfirmation` (W-06). Owner. */
export const GetSubmissionConfirmation = queryDescriptor({
  name: 'work.GetSubmissionConfirmation',
  input: z.object({ briefId: uuid }),
  output: z.object({
    briefId: uuid,
    ref: z.string(),
    purpose: z.enum(WORK_PURPOSES),
    status: z.enum(WORK_BRIEF_STATUSES),
    engagementId: uuid.nullable(),
    qualificationAttemptId: uuid.nullable(),
    briefTypeCode: z.string(),
    submission: z.object({ submissionId: uuid, revisionNo: z.number().int().positive(), submittedAt: instant, isOfflineQueued: z.boolean(), isLateOffline: z.boolean() }).nullable(),
    time: z.object({
      loggedSeconds: seconds,
      addedSeconds: seconds,
      outageCreditSeconds: seconds,
      totalSeconds: seconds,
      overEstimateSeconds: seconds,
      estimate,
      capSeconds: seconds.nullable(),
    }),
    rate,
    correction: correction.nullable(),
    correctionWindowOpen: z.boolean(),
    sessionId: uuid.nullable(),
    nextBrief: z.object({ readyCount: seconds, briefTypeCode: z.string(), estimate }).nullable(),
    today: z.object({ briefs: seconds, totalSeconds: seconds }),
    reportedProblem: z.object({ ref: z.string(), category: z.enum(WORK_REPORT_CATEGORIES), route: z.enum(WORK_REPORT_ROUTES) }).nullable(),
  }),
  errors: ['WORK.NOT_FOUND'],
});

const queueRow = z.object({
  briefTypeId: uuid,
  briefTypeCode: z.string(),
  labelKey: z.string(),
  readyCount: seconds,
  inProgressCount: seconds,
  asOf: instant,
  estimate: estimate.nullable(),
});
const briefRow = z.object({ briefId: uuid, ref: z.string(), status: z.enum(WORK_BRIEF_STATUSES), briefTypeCode: z.string(), reservedUntil: instant, reworkRound: z.number().int().nonnegative(), estimate });

/** `GetEngagementQueue` (E-23, W-06, E-15): available work and the practitioner's own in-flight briefs. */
export const GetEngagementQueue = queryDescriptor({
  name: 'work.GetEngagementQueue',
  input: z.object({ engagementId: uuid }),
  output: z.object({
    engagementId: uuid,
    eligibility: z
      .object({
        placementStatus: z.enum(['active', 'ended', 'none']),
        ready: z.boolean(),
        endsOn: z.string().nullable(),
        projectPaused: z.boolean(),
        newBriefsBlocked: z.boolean(),
        protectiveLockActive: z.boolean(),
        protectedCapReachedUntil: instant.nullable(),
        rate: rate.nullable(),
      })
      .nullable(),
    queue: z.array(queueRow),
    inProgress: z.array(briefRow),
    rework: z.array(briefRow),
    returned: z.array(briefRow.extend({ returnedAt: instant.nullable(), returnCause: z.string().nullable() })),
    workLog: z.object({ weekSeconds: seconds, monthSeconds: seconds, sessions: seconds }),
    reports: z.array(z.object({ reportId: uuid, ref: z.string(), category: z.enum(WORK_REPORT_CATEGORIES), status: z.enum(['sent', 'acknowledged', 'resolved']), createdAt: instant })),
  }),
});

export const EMPTY_STATE_REASONS = ['no_items', 'all_reserved', 'paused', 'not_eligible', 'restricted', 'protected_cap', 'no_engagement'] as const;

/** `GetEmptyState` (W-07): why there is no next brief; outlook and forecast are 14's. */
export const GetEmptyState = queryDescriptor({
  name: 'work.GetEmptyState',
  input: z.object({ engagementId: uuid.nullable() }),
  output: z.object({
    reason: z.enum(EMPTY_STATE_REASONS),
    engagementId: uuid.nullable(),
    protectedCapReachedUntil: instant.nullable(),
    inProgressElsewhere: seconds,
    asOf: instant.nullable(),
  }),
});

const workLogRow = z.object({
  sessionId: uuid,
  subjectType: z.enum(['brief', 'review', 'training_module', 'calibration_round', 'screening_conversation']),
  purpose: z.enum(WORK_PURPOSES).nullable(),
  briefId: uuid.nullable(),
  briefRef: z.string().nullable(),
  engagementId: uuid.nullable(),
  seq: z.number().int().positive(),
  openedAt: instant,
  closedAt: instant.nullable(),
  status: z.enum(['open', 'closed']),
  closeReason: z.string().nullable(),
  estimate: estimate.nullable(),
  loggedSeconds: seconds,
  addedSeconds: seconds,
  outageCreditSeconds: seconds,
  pausedSeconds: seconds,
  pauseCount: seconds,
  heldSeconds: seconds,
  totalSeconds: seconds,
  capSeconds: seconds.nullable(),
  briefStatus: z.enum(WORK_BRIEF_STATUSES).nullable(),
  submissionId: uuid.nullable(),
  corrections: z.array(correction),
  correctionWindowOpen: z.boolean(),
  cycleCutoffAt: instant.nullable(),
});

/** `GetWorkLog` (E-31, E-29, E-30, E-23): one row per session, estimate vs actual, corrections and their audit trail. */
export const GetWorkLog = queryDescriptor({
  name: 'work.GetWorkLog',
  input: z.object({
    engagementId: uuid.optional(),
    from: instant.optional(),
    to: instant.optional(),
    itemType: z.enum(['brief', 'qualification', 'training', 'calibration', 'review']).optional(),
    overEstimateOnly: z.boolean().default(false),
    limit: z.number().int().min(1).max(500).default(200),
  }),
  output: z.object({
    rows: z.array(workLogRow),
    summary: z.object({ totalSeconds: seconds, overEstimateSeconds: seconds, sessions: seconds, medianRatioBps: z.number().int().nullable() }),
  }),
});

/** `GetWorkLogPolicy` (M-11, E-49, W-01 tooltip). Public, anonymous callers too. */
export const GetWorkLogPolicy = queryDescriptor({
  name: 'work.GetWorkLogPolicy',
  input: z.object({}),
  output: z.object({
    eventTypes: z.array(z.string()),
    causes: z.array(z.string()),
    processEventTypes: z.array(z.object({ type: z.string(), enabled: z.boolean() })),
    pauseCapture: z.array(z.string()),
    idleHoldMinutes: z.number().int().positive(),
    neverCollected: z.array(z.string()),
    retention: z.object({ workLog: z.string(), processEvents: z.string() }),
    addTimeNoteRequired: z.boolean(),
  }),
});

/** `GetQualificationRun` (E-12): the attempt's briefs and their state; 12's SubmitQualificationAttempt needs all done. */
export const GetQualificationRun = queryDescriptor({
  name: 'work.GetQualificationRun',
  input: z.object({ attemptId: uuid }),
  output: z.object({
    attemptId: uuid,
    briefs: z.array(z.object({ briefId: uuid, ref: z.string(), slotNo: z.number().int().positive(), status: z.enum(WORK_BRIEF_STATUSES), briefTypeCode: z.string(), estimate, totalSeconds: seconds, reservedUntil: instant })),
    totalSeconds: seconds,
    estimate: estimate.nullable(),
    rate: rate.nullable(),
    capSeconds: seconds.nullable(),
    allDone: z.boolean(),
    requiresAttestation: z.boolean(),
    standardVersionId: uuid.nullable(),
  }),
});

/** `GetTrainingProgress` (E-21, E-20). */
export const GetTrainingProgress = queryDescriptor({
  name: 'work.GetTrainingProgress',
  input: z.object({ trainingModuleId: uuid }),
  output: z
    .object({
      progressId: uuid,
      status: z.enum(['in_progress', 'completed']),
      lessons: z.record(z.string(), z.object({ completed_at: z.string() })),
      knowledgeCheckAnswers: z.record(z.string(), z.unknown()),
      resumePoint: z.string().nullable(),
      standardVersionId: uuid,
      engagementId: uuid,
      session: sessionView.nullable(),
      totalSeconds: seconds,
      startedAt: instant,
      completedAt: instant.nullable(),
    })
    .nullable(),
});

/** `GetItemContent` (W-05, L-13, L-16 via 16 and 21): the manifest; RLS decides who may read it. */
export const GetItemContent = queryDescriptor({
  name: 'work.GetItemContent',
  input: z.object({ itemId: uuid }),
  output: z.object({
    itemId: uuid,
    status: z.enum(['queued', 'in_work', 'authored', 'finalised', 'withdrawn', 'content_deleted']),
    manifest: z.record(z.string(), z.unknown()).nullable(),
    contentSha256: z.string(),
    contentDeletedAt: instant.nullable(),
    protectedCategory: z.string().nullable(),
    contentNoteKey: z.string().nullable(),
  }),
  errors: ['WORK.NOT_FOUND'],
});

/** `ListComparableVerdicts` (16 agreement): normalised values and measures; pseudonymous author keys, no practitioner IDs. */
export const ListComparableVerdicts = queryDescriptor({
  name: 'work.ListComparableVerdicts',
  input: z.object({ itemIds: z.array(uuid).min(1).max(500) }),
  output: z.array(
    z.object({
      itemId: uuid,
      submissionId: uuid,
      authorKey: z.string(),
      briefTypeCode: z.string(),
      validatorKey: z.string(),
      measures: z.array(z.object({ question_key: z.string(), scale: z.string() })),
      values: z.array(z.object({ question_key: z.string(), scale: z.string(), value: z.unknown() })),
    }),
  ),
});

/** `GetVerdictExport` (21): delivery rows per finalised verdict; never qualification purpose (C15, I19). */
export const GetVerdictExport = queryDescriptor({
  name: 'work.GetVerdictExport',
  input: z.object({ itemIds: z.array(uuid).min(1).max(500) }),
  output: z.array(z.object({ itemId: uuid, submissionId: uuid, schema: z.string(), record: z.record(z.string(), z.unknown()) })),
});

/** `GetSubmissionForReview` (W-05, E-27): what the Referee judges, in the author's order. Assigned Referee only. */
export const GetSubmissionForReview = queryDescriptor({
  name: 'work.GetSubmissionForReview',
  input: z.object({ submissionId: uuid }),
  output: z.object({
    submissionId: uuid,
    briefId: uuid,
    briefRef: z.string(),
    itemId: uuid,
    revisionNo: z.number().int().positive(),
    kind: z.enum(['initial', 'rework']),
    submittedAt: instant,
    answers: z.record(z.string(), z.unknown()).nullable(),
    briefTypeCode: z.string(),
    rendererKey: z.string(),
    config: z.record(z.string(), z.unknown()),
    content: z.record(z.string(), z.unknown()).nullable(),
    standardVersionId: uuid,
    orderSeed: z.number().int().nonnegative(),
    clauseCitationIds: z.array(uuid),
    attested: z.boolean(),
  }),
  errors: ['WORK.NOT_FOUND'],
});

const reportRow = z.object({
  reportId: uuid,
  ref: z.string(),
  briefId: uuid,
  briefRef: z.string().nullable(),
  itemId: uuid,
  labOrgId: uuid.nullable(),
  category: z.enum(WORK_REPORT_CATEGORIES),
  route: z.enum(WORK_REPORT_ROUTES),
  reporterRole: z.enum(['author', 'referee']),
  status: z.enum(['sent', 'acknowledged', 'resolved']),
  briefHandling: z.enum(['keep_working', 'set_aside', 'released', 'hidden_and_held']),
  description: z.string().nullable(),
  createdAt: instant,
  acknowledgedAt: instant.nullable(),
  resolvedAt: instant.nullable(),
  resolution: z.string().nullable(),
  resolutionNote: z.string().nullable(),
  ackDueAt: instant.nullable(),
  duplicates: seconds,
});

/** `ListProblemReports` (A-07 route queues, E-23 notices, E-55): own reports, or the routes the staff member works. */
export const ListProblemReports = queryDescriptor({
  name: 'work.ListProblemReports',
  input: z.object({
    scope: z.enum(['own', 'route']),
    briefId: uuid.optional(),
    itemId: uuid.optional(),
    route: z.enum(WORK_REPORT_ROUTES).optional(),
    status: z.enum(['sent', 'acknowledged', 'resolved', 'open']).optional(),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  output: z.array(reportRow),
});

/** `ListPendingTimeCorrections` (A-07): staff, tenant-scoped by the grant. */
export const ListPendingTimeCorrections = queryDescriptor({
  name: 'work.ListPendingTimeCorrections',
  input: z.object({ labOrgId: uuid.optional() }),
  output: z.array(
    z.object({
      correctionId: uuid,
      briefRef: z.string(),
      submissionId: uuid,
      labOrgId: uuid.nullable(),
      loggedSeconds: seconds,
      requestedSeconds: seconds,
      deltaSeconds: z.number().int(),
      reason: z.string(),
      estimate,
      requestedAt: instant,
      reviewDueAt: instant,
      overdue: z.boolean(),
    }),
  ),
});

/** `ListPractitionersWithWorkInWindow` (22 recipient query of `platform.maintenance_scheduled`). app_system; IDs only. */
export const ListPractitionersWithWorkInWindow = queryDescriptor({
  name: 'work.ListPractitionersWithWorkInWindow',
  input: z.object({ startsAt: instant, endsAt: instant }),
  output: z.array(z.object({ practitionerId: uuid, earliestAt: instant })),
});

/** `GetItemImport` (L-04, A-07; 22 `lab.item_import_result`): status and counts, first rejection codes, no content. */
export const GetItemImport = queryDescriptor({
  name: 'work.GetItemImport',
  input: z.object({ importId: uuid }),
  output: z.object({
    importId: uuid,
    labOrgId: uuid,
    projectId: uuid,
    engagementId: uuid,
    source: z.enum(['upload', 'api', 'bucket']),
    status: z.enum(['received', 'validating', 'completed', 'completed_with_errors', 'failed']),
    rowCount: seconds,
    acceptedCount: seconds,
    rejectedCount: seconds,
    failureCode: z.string().nullable(),
    startedAt: instant.nullable(),
    completedAt: instant.nullable(),
    errorReportFileId: uuid.nullable(),
  }),
  errors: ['WORK.NOT_FOUND'],
});

/** `GetProcessEvidence` (A-15 via 16, 25): content-free process events for a submission's session. */
export const GetProcessEvidence = queryDescriptor({
  name: 'work.GetProcessEvidence',
  input: z.object({ submissionId: uuid }),
  output: z.array(
    z.object({
      type: z.string(),
      questionKey: z.string().nullable(),
      charCount: z.number().int().nonnegative().nullable(),
      outcome: z.string().nullable(),
      criticNoteId: z.string().nullable(),
      occurredAt: instant,
    }),
  ),
});

/** `GetWorkLogTotalsForCycle` (17, A-16/A-17): closed-session totals per practitioner in a window. System. */
export const GetWorkLogTotalsForCycle = queryDescriptor({
  name: 'work.GetWorkLogTotalsForCycle',
  input: z.object({ from: instant, to: instant }),
  output: z.array(z.object({ practitionerId: uuid, sessions: seconds, focusedSeconds: seconds, creditedSeconds: seconds })),
});

/** `GetWorkLogReconciliation` (17 pre-run check, A-17): sessions whose totals differ from the fold of their events (I6). */
export const GetWorkLogReconciliation = queryDescriptor({
  name: 'work.GetWorkLogReconciliation',
  input: z.object({ from: instant, to: instant }),
  output: z.object({
    checked: seconds,
    mismatches: z.array(z.object({ sessionId: uuid, field: z.string(), stored: z.number().int(), folded: z.number().int() })),
  }),
});

/** `GetEstimateAccuracy` (A-07 tile, L-04, 20): actual ÷ estimate upper bound per type and config version, n ≥ 5. */
export const GetEstimateAccuracy = queryDescriptor({
  name: 'work.GetEstimateAccuracy',
  input: z.object({ engagementId: uuid.optional() }),
  output: z.array(z.object({ engagementId: uuid.nullable(), briefTypeCode: z.string(), configVersionId: uuid, n: seconds, ratioBps: z.number().int().nonnegative(), overEstimateShareBps: z.number().int().nonnegative() })),
});

/** `GetBriefTypeCatalogue` (L-02 card picker, A-09). */
export const GetBriefTypeCatalogue = queryDescriptor({
  name: 'work.GetBriefTypeCatalogue',
  input: z.object({}),
  output: z.array(
    z.object({
      briefTypeId: uuid,
      code: z.string(),
      labelKey: z.string(),
      phase: z.enum(['mvp', 'v1', 'v2']),
      status: z.enum(['active', 'deprecated', 'retired']),
      mobileCapable: z.boolean(),
      purposes: z.array(z.string()),
      currentVersionId: uuid.nullable(),
      versions: z.array(z.object({ versionId: uuid, version: z.string(), status: z.enum(['registered', 'active', 'deprecated', 'retired']), capabilities: z.array(z.string()), rendererKey: z.string() })),
    }),
  ),
});

/** `ListCompletedTraining` (19 Record, 14). System. */
export const ListCompletedTraining = queryDescriptor({
  name: 'work.ListCompletedTraining',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ trainingModuleId: uuid, standardVersionId: uuid, engagementId: uuid, startedAt: instant, completedAt: instant })),
});

/**
 * `GetWeeklyHoursByField` (14 forecast). [decided in build] Work holds no field; rows are per engagement and ISO week
 * and 14 maps engagements to fields with its own data. Aggregates only.
 */
export const GetWeeklyHoursByField = queryDescriptor({
  name: 'work.GetWeeklyHoursByField',
  input: z.object({ weeks: z.number().int().min(1).max(52).default(12) }),
  output: z.array(z.object({ engagementId: uuid, isoWeek: z.string(), workedSeconds: seconds, practitioners: seconds })),
});

/** `GetEngagementTimeStats` (16, 19): per brief type, median and range of session seconds and rework share; n ≥ 5. */
export const GetEngagementTimeStats = queryDescriptor({
  name: 'work.GetEngagementTimeStats',
  input: z.object({ engagementId: uuid }),
  output: z.array(z.object({ briefTypeCode: z.string(), n: seconds, medianSeconds: seconds, p10Seconds: seconds, p90Seconds: seconds, reworkShareBps: z.number().int().nonnegative() })),
});

/**
 * `GetSubmissionFacts` (16 §4.1 step 2 intake and the §4.10 time-length check; 35 R-070): the facts Quality samples
 * and projects. `GetSubmissionForReview` is the Referee-facing read and deliberately carries no author or tenant, so
 * sampling needs its own query. System only.
 *
 * There is no `fieldId`: 15 holds none (no column on briefs, items or submissions, and no cross-module read, 00 §4 /
 * R-021). `placementId` is here instead, so the caller resolves the field from 14's `GetPlacementSummary`
 * [decided in build: expose the placement rather than invent a field on 15's tables].
 */
export const GetSubmissionFacts = queryDescriptor({
  name: 'work.GetSubmissionFacts',
  input: z.object({ submissionId: uuid }),
  output: z.object({
    submissionId: uuid,
    briefId: uuid,
    itemId: uuid,
    labOrgId: uuid.nullable(),
    projectId: uuid.nullable(),
    engagementId: uuid.nullable(),
    /** 14's placement, from which the caller reads the field (`staffing.GetPlacementSummary`). */
    placementId: uuid.nullable(),
    authorPractitionerId: uuid,
    briefTypeCode: z.string(),
    purpose: z.string(),
    revisionNo: z.number().int().positive(),
    standardVersionId: uuid,
    submittedAt: z.string(),
    answers: z.record(z.string(), z.unknown()).nullable(),
    /** Characters in every free-text answer value (input to 16's `time_length_anomaly`). */
    freeTextCharacters: seconds,
    /** Other practitioners who authored the same item (overlap authorings), never the author themself. */
    coAuthorPractitionerIds: z.array(uuid),
  }),
  errors: ['WORK.NOT_FOUND'],
});

/**
 * `GetPractitionerEngagementTimeStats` (19 Record finalisation): the per-practitioner variant of
 * `GetEngagementTimeStats`, so a Practice Record entry can show `hours_logged` instead of null.
 *
 * C20 / C9 / D-07: this is **never** reachable by a lab member. The query is `app_system` only, the Work log is not
 * lab-readable at all, and nothing here is aggregated across people — which is exactly why it must stay off every
 * lab surface. The owner-facing figure 19 renders is the practitioner's own time, and 19 shows it only when the
 * holder has `show_hours` on.
 */
export const GetPractitionerEngagementTimeStats = queryDescriptor({
  name: 'work.GetPractitionerEngagementTimeStats',
  input: z.object({ engagementId: uuid, practitionerId: uuid }),
  output: z.object({
    engagementId: uuid,
    practitionerId: uuid,
    /** Logged + added + outage-credited seconds on closed sessions; focused time only (no spyware, C20). */
    loggedSeconds: seconds,
    sessions: seconds,
    briefsWorked: seconds,
    reworkSessions: seconds,
    firstClosedAt: z.string().nullable(),
    lastClosedAt: z.string().nullable(),
  }),
});

/** `CountTrainingInProgress` (13 `RetireTrainingModule` guard). */
export const CountTrainingInProgress = queryDescriptor({
  name: 'work.CountTrainingInProgress',
  input: z.object({ trainingModuleId: uuid }),
  output: z.object({ count: seconds }),
});

/** `ExportPractitionerData` (10 exporter registry; 34 §9.4 parts for E-49). */
export const ExportPractitionerData = queryDescriptor({
  name: 'work.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    briefs: z.array(z.record(z.string(), z.unknown())),
    submissions: z.array(z.record(z.string(), z.unknown())),
    workSessions: z.array(z.record(z.string(), z.unknown())),
    workLogEvents: z.array(z.record(z.string(), z.unknown())),
    notes: z.array(z.record(z.string(), z.unknown())),
    timeCorrections: z.array(z.record(z.string(), z.unknown())),
    skips: z.array(z.record(z.string(), z.unknown())),
    problemReports: z.array(z.record(z.string(), z.unknown())),
    trainingProgress: z.array(z.record(z.string(), z.unknown())),
    processEvents: z.array(z.record(z.string(), z.unknown())),
  }),
});
