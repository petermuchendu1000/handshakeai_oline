/**
 * Typed query descriptors for module 16 Quality (16 §5.2; 33 §2.4 step 1), hand-written beside the generated names.
 * Pages (W-05, E-26–E-28, E-45, L-10–L-16, A-11–A-15) and other modules (12, 13, 15, 19, 21, 18, 24, 10) call these;
 * `modules/quality/src/queries/` registers the implementations. Lab-facing outputs carry no practitioner ids,
 * names or per-person time (C15, C20, X10): only pseudonyms and suppressed aggregates.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const instant = z.iso.datetime({ offset: true });

export const QUALITY_BANDS = ['below', 'approaching', 'meets', 'exceeds'] as const;
export const QUALITY_BRIEF_TYPES = ['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code'] as const;
export const QUALITY_REPORTING_STATES = ['reportable', 'preliminary', 'insufficient_n', 'not_computable'] as const;

/** One agreement or accuracy figure as every page shows it (C16, Q-INV-5): value, CI, n, ceiling, method, state. */
export const qualityFigure = z.object({
  snapshotId: uuid,
  metricKind: z.string(),
  coefficient: z.string(),
  unitKey: z.string().nullable(),
  value: z.number().nullable(),
  ciLow: z.number().nullable(),
  ciHigh: z.number().nullable(),
  ciMethod: z.string(),
  confidenceBps: z.number().int(),
  nUnits: z.number().int(),
  nRaters: z.number().int().nullable(),
  nItems: z.number().int(),
  reportingState: z.enum(QUALITY_REPORTING_STATES),
  prevalenceFlag: z.boolean(),
  ceilingKind: z.enum(['project_measured', 'pooled_task_family', 'published_reference', 'none']),
  ceilingValue: z.number().nullable(),
  ceilingCiLow: z.number().nullable(),
  ceilingCiHigh: z.number().nullable(),
  ceilingStatus: z.string().nullable(),
  ceilingReference: z.object({ label: z.string(), citation: z.string(), statistic: z.string(), valueBps: z.number().int() }).nullable(),
  targetValue: z.number().nullable(),
  targetStatus: z.enum(['meets', 'below', 'inconclusive', 'not_set']),
  methodVersion: z.string(),
  periodStart: instant.nullable(),
  periodEnd: instant,
});
export type QualityFigure = z.infer<typeof qualityFigure>;

const issueMessage = z.object({
  messageId: uuid,
  authorKind: z.enum(['referee', 'author', 'second_referee', 'qa_staff', 'system']),
  messageKind: z.string(),
  body: z.string().nullable(),
  editsMessageId: uuid.nullable(),
  recordedAt: instant,
});

const issueView = z.object({
  issueId: uuid,
  issueNo: z.number().int(),
  anchorKind: z.string(),
  anchor: z.record(z.string(), z.unknown()),
  categoryKey: z.string(),
  clauseId: uuid,
  severity: z.enum(['must_fix', 'note']),
  comment: z.string(),
  suggestedCorrection: z.string().nullable(),
  status: z.string(),
  withdrawnReason: z.string().nullable(),
  carriedFromIssueId: uuid.nullable(),
  messages: z.array(issueMessage),
});

/** `GetReviewWorkspace` (W-05): the Referee's review. Author verdict withheld until the own verdict when blind-first. */
export const GetReviewWorkspace = queryDescriptor({
  name: 'quality.GetReviewWorkspace',
  input: z.object({ reviewId: uuid }),
  output: z.object({
    reviewId: uuid,
    assessmentId: uuid,
    submissionId: uuid,
    itemId: uuid,
    reviewKind: z.enum(['standard', 'double_blind', 'item_adjudication', 'escalation', 'challenge']),
    status: z.enum(['in_progress', 'decided', 'released', 'voided']),
    decision: z.string().nullable(),
    band: z.enum(QUALITY_BANDS).nullable(),
    blindFirst: z.boolean(),
    ownVerdictRecorded: z.boolean(),
    authorVerdictVisible: z.boolean(),
    standardVersionId: uuid,
    fieldId: uuid,
    briefType: z.enum(QUALITY_BRIEF_TYPES),
    reworkRound: z.number().int(),
    reworkRoundCap: z.number().int().nullable(),
    reservedUntil: instant.nullable(),
    authorPseudonym: z.string().nullable(),
    authorRecentOutcomes: z.array(z.object({ outcomeType: z.string().nullable(), band: z.string().nullable(), decidedAt: instant })),
    issueCategories: z.array(z.object({ key: z.string(), label: z.string() })),
    issues: z.array(issueView),
    challenge: z.object({ challengeId: uuid, ref: z.string(), statement: z.string().nullable(), points: z.array(z.object({ pointId: uuid, pointKind: z.string(), issueId: uuid.nullable(), criterionKey: z.string().nullable() })) }).nullable(),
  }),
  errors: ['QUALITY.NOT_FOUND'],
});

/** `GetRefereeQueue` (E-45). */
export const GetRefereeQueue = queryDescriptor({
  name: 'quality.GetRefereeQueue',
  input: z.object({}),
  output: z.object({
    qualifications: z.array(z.object({ qualificationId: uuid, fieldId: uuid, status: z.string(), levelSource: z.string(), lastCalibratedAt: instant.nullable() })),
    queues: z.array(z.object({ engagementId: uuid.nullable(), fieldId: uuid, standardVersionId: uuid, waiting: z.number().int(), oldestAt: instant })),
    openReviews: z.array(z.object({ reviewId: uuid, reviewKind: z.string(), reservedUntil: instant.nullable(), startedAt: instant })),
    challengeAssignments: z.array(z.object({ challengeId: uuid, ref: z.string(), status: z.string(), dueAt: instant.nullable() })),
    record: z.object({ decided90d: z.number().int(), challenges90d: z.number().int(), reversed90d: z.number().int(), reversalRate: z.object({ value: z.number(), low: z.number(), high: z.number() }).nullable() }),
    upcomingCalibration: z.array(z.object({ roundId: uuid, status: z.string(), purpose: z.string() })),
    reviewsLast24h: z.number().int(),
  }),
});

/** `GetReviewRecord` (E-26): the practitioner's own Review record. */
export const GetReviewRecord = queryDescriptor({
  name: 'quality.GetReviewRecord',
  input: z.object({ periodStart: instant.optional(), periodEnd: instant.optional() }),
  output: z.object({
    band: z.enum(QUALITY_BANDS).nullable(),
    minReviewsForBand: z.number().int(),
    basis: z.object({ reviews: z.number().int(), briefs: z.number().int(), reviewRateBps: z.number().int().nullable() }),
    bandDistribution: z.record(z.string(), z.number().int()),
    weekly: z.array(z.object({ week: z.string(), n: z.number().int(), band: z.enum(QUALITY_BANDS).nullable() })),
    clausesMostCited: z.array(z.object({ clauseId: uuid, count: z.number().int() })),
    reviews: z.array(z.object({ reviewId: uuid, decidedAt: instant, outcomeType: z.string().nullable(), band: z.string().nullable(), itemId: uuid, engagementId: uuid.nullable(), challengeStatus: z.string().nullable() })),
    challenges: z.object({ submitted: z.number().int(), decided: z.number().int(), revised: z.number().int(), overturned: z.number().int() }),
  }),
});

/** `GetReviewDetail` (E-27): one decisive review of the author's work, after decision. */
export const GetReviewDetail = queryDescriptor({
  name: 'quality.GetReviewDetail',
  input: z.object({ reviewId: uuid }),
  output: z.object({
    reviewId: uuid,
    assessmentId: uuid,
    submissionId: uuid,
    itemId: uuid,
    refereeLabel: z.string(),
    fieldId: uuid,
    isAdjacentField: z.boolean(),
    standardVersionId: uuid,
    decision: z.string(),
    outcomeType: z.string().nullable(),
    band: z.enum(QUALITY_BANDS).nullable(),
    coverMessage: z.string().nullable(),
    decidedAt: instant,
    reworkRound: z.number().int(),
    assessmentStatus: z.string(),
    challengeWindowClosesAt: instant.nullable(),
    challengeWindowOpen: z.boolean(),
    challenge: z.object({ challengeId: uuid, ref: z.string(), status: z.string() }).nullable(),
    issues: z.array(issueView),
    timeline: z.array(z.object({ kind: z.string(), at: instant })),
  }),
  errors: ['QUALITY.NOT_FOUND'],
});

const challengePointView = z.object({
  pointId: uuid,
  pointKind: z.enum(['overall_outcome', 'issue', 'clause_applied', 'criterion_band', 'reference_verdict']),
  issueId: uuid.nullable(),
  criterionKey: z.string().nullable(),
  outcome: z.enum(['upheld', 'revised', 'overturned']).nullable(),
  outcomeReasoning: z.string().nullable(),
});

/** `GetChallenge` (E-28, A-14): challenger, assigned second Referee (original Referee redacted) or staff. */
export const GetChallenge = queryDescriptor({
  name: 'quality.GetChallenge',
  input: z.object({ challengeId: uuid.optional(), reviewId: uuid.optional() }),
  output: z
    .object({
      challengeId: uuid,
      ref: z.string(),
      subjectType: z.enum(['review', 'qualification_result', 'calibration_reference']),
      reviewId: uuid.nullable(),
      status: z.enum(['draft', 'submitted', 'assigned', 'decided', 'withdrawn', 'expired']),
      statement: z.string().nullable(),
      attachmentCount: z.number().int(),
      points: z.array(challengePointView),
      windowClosesAt: instant,
      submittedAt: instant.nullable(),
      assignedAt: instant.nullable(),
      decidedAt: instant.nullable(),
      assignmentRule: z.string().nullable(),
      assignmentNote: z.string().nullable(),
      dueAt: instant.nullable(),
      slaStatus: z.string().nullable(),
      secondRefereeLabel: z.string().nullable(),
      originalRefereeLabel: z.string().nullable(),
      viewerRole: z.enum(['challenger', 'second_referee', 'staff']),
      decision: z.object({ outcome: z.string(), newDecision: z.string().nullable(), newBand: z.string().nullable(), effect: z.string(), decisionRecordId: uuid, onTime: z.boolean() }).nullable(),
    })
    .nullable(),
});

/** `GetChallengeQueue` (A-14). */
export const GetChallengeQueue = queryDescriptor({
  name: 'quality.GetChallengeQueue',
  input: z.object({ status: z.enum(['open', 'decided', 'all']).default('open') }),
  output: z.object({
    rows: z.array(
      z.object({
        challengeId: uuid,
        ref: z.string(),
        fieldId: uuid,
        subjectType: z.string(),
        status: z.string(),
        submittedAt: instant.nullable(),
        dueAt: instant.nullable(),
        slaStatus: z.string().nullable(),
        assignmentRule: z.string().nullable(),
        secondRefereeLabel: z.string().nullable(),
        originalRefereeLabel: z.string().nullable(),
        exclusionCount: z.number().int(),
        outcome: z.string().nullable(),
      }),
    ),
    counts: z.object({ submitted: z.number().int(), assigned: z.number().int(), atRisk: z.number().int(), breached: z.number().int(), decided30d: z.number().int() }),
  }),
});

/** `GetCalibrationResults` (E-22, E-20 summary). References only for items already scored for this practitioner. */
export const GetCalibrationResults = queryDescriptor({
  name: 'quality.GetCalibrationResults',
  input: z.object({ engagementId: uuid.optional(), roundId: uuid.optional() }),
  output: z.object({
    rounds: z.array(z.object({ roundId: uuid, roundNo: z.number().int(), purpose: z.string(), status: z.string(), outcome: z.string().nullable(), matchedCount: z.number().int().nullable(), scoredCount: z.number().int().nullable(), itemCount: z.number().int(), thresholdCount: z.number().int(), completedAt: instant.nullable() })),
    selected: z
      .object({
        roundId: uuid,
        status: z.string(),
        outcome: z.string().nullable(),
        firstCompletedOutcome: z.string().nullable(),
        itemCount: z.number().int(),
        thresholdCount: z.number().int(),
        matchedCount: z.number().int().nullable(),
        scoredCount: z.number().int().nullable(),
        pendingDisputeCount: z.number().int(),
        results: z.array(z.object({ resultId: uuid, goldItemId: uuid, briefId: uuid, isMatch: z.boolean(), status: z.string(), resultVersion: z.number().int(), decidingClauseId: uuid.nullable(), unitResults: z.record(z.string(), z.unknown()), rationale: z.string().nullable(), corrected: z.boolean() })),
        engagementFirstRoundMedian: z.object({ value: z.number(), n: z.number().int() }).nullable(),
      })
      .nullable(),
  }),
});

/** `GetQaOverview` (A-11). */
export const GetQaOverview = queryDescriptor({
  name: 'quality.GetQaOverview',
  input: z.object({ projectId: uuid.optional() }),
  output: z.object({
    tiles: z.object({ awaitingReview: z.number().int(), inReview: z.number().int(), openChallenges: z.number().int(), challengesAtRisk: z.number().int(), challengesBreached: z.number().int(), activeReferees: z.number().int(), openFlags: z.number().int(), openSignals: z.number().int(), disputedGoldItems: z.number().int() }),
    matrix: z.array(z.object({ projectId: uuid.nullable(), fieldId: uuid.nullable(), figure: qualityFigure })),
    alerts: z.array(z.object({ projectId: uuid, metricKind: z.string(), consecutiveDays: z.number().int(), raisedAt: instant })),
    fairness: z.array(z.object({ cohortKey: z.string(), value: z.number().nullable(), n: z.number().int(), periodEnd: instant })),
    lastRuns: z.array(z.object({ runId: uuid, projectId: uuid.nullable(), trigger: z.string(), status: z.string(), asOf: instant, completedAt: instant.nullable() })),
  }),
});

/** `GetRefereeRoster` (A-12). */
export const GetRefereeRoster = queryDescriptor({
  name: 'quality.GetRefereeRoster',
  input: z.object({ fieldId: uuid.optional() }),
  output: z.array(
    z.object({
      qualificationId: uuid,
      practitionerId: uuid,
      refereeLabel: z.string(),
      fieldId: uuid,
      status: z.string(),
      levelSource: z.string(),
      qualifiedAt: instant.nullable(),
      lastCalibratedAt: instant.nullable(),
      reviewsLast24h: z.number().int(),
      loadCapPerDay: z.number().int().nullable(),
      decidedChallenges90d: z.number().int(),
      reversed90d: z.number().int(),
      flags: z.array(z.object({ flagId: uuid, kind: z.string(), recordedAt: instant, n: z.number().int().nullable() })),
      assignments: z.array(z.object({ assignmentId: uuid, projectId: uuid, engagementId: uuid.nullable(), isAdjacentField: z.boolean(), status: z.string(), startedAt: instant })),
    }),
  ),
});

/** `GetGoldSets` (A-13). */
export const GetGoldSets = queryDescriptor({
  name: 'quality.GetGoldSets',
  input: z.object({ goldSetVersionId: uuid.optional() }),
  output: z.object({
    sets: z.array(
      z.object({
        goldSetId: uuid,
        name: z.string(),
        fieldId: uuid,
        briefType: z.string(),
        source: z.string(),
        purpose: z.string(),
        status: z.string(),
        projectId: uuid.nullable(),
        versions: z.array(z.object({ goldSetVersionId: uuid, versionNo: z.number().int(), status: z.string(), itemCount: z.number().int(), standardVersionId: uuid, publishedAt: instant.nullable(), contentSha256: z.string().nullable() })),
      }),
    ),
    selected: z
      .object({
        goldSetVersionId: uuid,
        status: z.string(),
        items: z.array(z.object({ goldItemId: uuid, itemId: uuid, status: z.string(), adjudicatorCount: z.number().int(), adjudicationAgreementBps: z.number().int().nullable(), exposureCount: z.number().int(), referenceValues: z.record(z.string(), z.unknown()).nullable(), rationale: z.string().nullable(), retireReason: z.string().nullable(), adjudications: z.array(z.object({ role: z.string(), round: z.string(), values: z.record(z.string(), z.unknown()), recordedAt: instant })) })),
      })
      .nullable(),
    disputedCount: z.number().int(),
  }),
});

/** `GetInvestigations` (A-15). Subjects as staff pseudonym labels; Work log totals only (no keystrokes, C9). */
export const GetInvestigations = queryDescriptor({
  name: 'quality.GetInvestigations',
  input: z.object({ investigationId: uuid.optional() }),
  output: z.object({
    signals: z.array(z.object({ signalId: uuid, subjectPractitionerId: uuid, signalType: z.string(), signalClass: z.string(), strength: z.string(), status: z.string(), score: z.number().nullable(), investigationId: uuid.nullable(), createdAt: instant })),
    investigations: z.array(z.object({ investigationId: uuid, subjectPractitionerId: uuid, projectId: uuid.nullable(), status: z.string(), independentSignalCount: z.number().int(), hasNonDetectorSignal: z.boolean(), outcome: z.string().nullable(), accountRequestedAt: instant.nullable(), accountReceivedAt: instant.nullable(), createdAt: instant })),
    selected: z
      .object({
        investigationId: uuid,
        status: z.string(),
        signals: z.array(z.object({ signalId: uuid, signalType: z.string(), signalClass: z.string(), strength: z.string(), details: z.record(z.string(), z.unknown()) })),
        checklist: z.array(z.object({ key: z.string(), met: z.boolean() })),
        analysis: z.string().nullable(),
        outcome: z.string().nullable(),
        decisionRecordId: uuid.nullable(),
      })
      .nullable(),
  }),
});

/** `GetPilot` (L-10). */
export const GetPilot = queryDescriptor({
  name: 'quality.GetPilot',
  input: z.object({ projectId: uuid, roundNo: z.number().int().positive().optional() }),
  output: z.object({
    rounds: z.array(z.object({ pilotRoundId: uuid, roundNo: z.number().int(), status: z.string() })),
    round: z
      .object({
        pilotRoundId: uuid,
        roundNo: z.number().int(),
        status: z.string(),
        plannedItemCount: z.number().int(),
        practitionerCount: z.number().int(),
        refereeCount: z.number().int(),
        standardVersionId: uuid,
        decision: z.enum(['go', 'revise', 'stop']).nullable(),
        decisionNote: z.string().nullable(),
        decidedAt: instant.nullable(),
        resultsReadyAt: instant.nullable(),
        criteria: z.array(z.object({ criterionKey: z.string(), criterionText: z.string(), metric: z.string(), target: z.object({ op: z.string(), value: z.number() }), observed: z.object({ value: z.number().nullable(), ciLow: z.number().nullable(), ciHigh: z.number().nullable(), n: z.number().int() }).nullable(), status: z.enum(['met', 'not_met', 'not_measurable']) })),
        figures: z.array(qualityFigure),
        disagreementMap: z.array(z.object({ clauseId: uuid.nullable(), unitKey: z.string().nullable(), disagreement: z.number().nullable(), n: z.number().int(), reportingState: z.string() })),
        referenceDisagreements: z.array(z.object({ goldItemId: uuid, itemId: uuid, n: z.number().int(), matchShare: z.number().nullable(), actions: z.array(z.string()) })),
      })
      .nullable(),
  }),
});

/** `GetQualityDashboard` (L-11). Every figure with its ceiling, CI, n and method; small cells suppressed. */
export const GetQualityDashboard = queryDescriptor({
  name: 'quality.GetQualityDashboard',
  input: z.object({ projectId: uuid, batchId: uuid.optional() }),
  output: z.object({
    asOf: instant.nullable(),
    headline: z.object({ agreement: qualityFigure.nullable(), accuracy: qualityFigure.nullable(), expertCeiling: qualityFigure.nullable() }),
    trend: z.array(qualityFigure),
    breakdowns: z.array(qualityFigure),
    reviewActivity: z.object({ reviewed: z.number().int(), submitted: z.number().int(), reworkRate: z.object({ value: z.number(), low: z.number(), high: z.number(), nEff: z.number() }).nullable(), challengeRate: z.object({ value: z.number(), low: z.number(), high: z.number(), n: z.number().int() }).nullable(), reversalRate: z.object({ value: z.number(), low: z.number(), high: z.number(), n: z.number().int() }).nullable() }),
    authenticity: z.object({ signals: z.number().int(), investigations: z.number().int(), findingsRestrictionProposed: z.number().int(), cleared: z.number().int() }),
    alerts: z.array(z.object({ metricKind: z.string(), consecutiveDays: z.number().int(), raisedAt: instant })),
    method: z.object({ methodKey: z.string(), versionNo: z.number().int(), plainSummary: z.string() }).nullable(),
    labMinCellN: z.number().int(),
  }),
});

/** `GetPerformanceTables` (L-12, v1): pseudonymous rows only; hidden below 5 practitioners; cells n ≥ 20. */
export const GetPerformanceTables = queryDescriptor({
  name: 'quality.GetPerformanceTables',
  input: z.object({ projectId: uuid }),
  output: z.object({
    hidden: z.boolean(),
    panelSize: z.number().int().nullable(),
    minPanel: z.number().int(),
    minItems: z.number().int(),
    rows: z.array(z.object({ pseudonym: z.string(), acceptedOnFirstReview: z.object({ value: z.number(), low: z.number(), high: z.number(), n: z.number().int() }).nullable(), goldAccuracy: z.object({ value: z.number(), low: z.number(), high: z.number(), n: z.number().int() }).nullable() })),
  }),
});

/** `GetSample` (L-13): items with statuses; detail tabs. Verdicts only after the item clears review. */
export const GetSample = queryDescriptor({
  name: 'quality.GetSample',
  input: z.object({ projectId: uuid, itemId: uuid.optional(), batchItemIds: z.array(uuid).max(500).optional() }),
  output: z.object({
    items: z.array(z.object({ itemId: uuid, verdictVersion: z.number().int().nullable(), howReached: z.string().nullable(), reviewed: z.boolean(), flagged: z.boolean(), finalisedAt: instant.nullable() })),
    detail: z
      .object({
        itemId: uuid,
        verdict: z.record(z.string(), z.unknown()).nullable(),
        versions: z.array(z.object({ versionNo: z.number().int(), howReached: z.string(), finalisedReason: z.string(), recordedAt: instant })),
        reviews: z.array(z.object({ refereeLabel: z.string(), outcomeType: z.string().nullable(), band: z.string().nullable(), decidedAt: instant.nullable(), issues: z.array(z.object({ clauseId: uuid, categoryKey: z.string(), severity: z.string(), comment: z.string(), status: z.string() })) })),
        standardVersionId: uuid.nullable(),
      })
      .nullable(),
  }),
});

const labIssueRow = z.object({
  labIssueId: uuid,
  ref: z.string(),
  category: z.string(),
  title: z.string(),
  status: z.string(),
  ownerRole: z.enum(['referee', 'delivery_lead', 'standards_author']),
  itemCount: z.number().int(),
  createdAt: instant,
  firstResponseDueAt: instant.nullable(),
  resolvedAt: instant.nullable(),
  resolutionType: z.string().nullable(),
});

/** `ListLabIssues` (L-14). */
export const ListLabIssues = queryDescriptor({
  name: 'quality.ListLabIssues',
  input: z.object({ projectId: uuid.optional() }),
  output: z.array(labIssueRow),
});

/** `GetLabIssue` (L-14): lab-visible thread; internal messages hidden from the lab; roles, never names. */
export const GetLabIssue = queryDescriptor({
  name: 'quality.GetLabIssue',
  input: z.object({ labIssueId: uuid }),
  output: labIssueRow
    .extend({
      projectId: uuid,
      description: z.string(),
      linkedClauseId: uuid.nullable(),
      resolutionNote: z.string().nullable(),
      itemIds: z.array(uuid),
      messages: z.array(z.object({ authorRole: z.string(), visibility: z.string(), body: z.string().nullable(), recordedAt: instant })),
    })
    .nullable(),
});

/** `GetQualityHeadline` (13 GetProject, L-04). */
export const GetQualityHeadline = queryDescriptor({
  name: 'quality.GetQualityHeadline',
  input: z.object({ projectId: uuid }),
  output: z.object({ agreement: qualityFigure.nullable(), accuracy: qualityFigure.nullable(), asOf: instant.nullable() }),
});

/** `GetBatchQualitySummary` (21 GenerateDatasheet, L-16). */
export const GetBatchQualitySummary = queryDescriptor({
  name: 'quality.GetBatchQualitySummary',
  input: z.object({ batchId: uuid, projectId: uuid }),
  output: z.object({
    computed: z.boolean(),
    runId: uuid.nullable(),
    agreement: qualityFigure.nullable(),
    agreementByCriterion: z.array(qualityFigure),
    accuracy: qualityFigure.nullable(),
    reworkRate: z.object({ value: z.number(), low: z.number(), high: z.number(), n: z.number().int() }).nullable(),
    challengeOutcomes: z.object({ decided: z.number().int(), upheld: z.number().int(), revised: z.number().int(), overturned: z.number().int() }),
    authenticity: z.object({ signals: z.number().int(), investigated: z.number().int(), confirmed: z.number().int() }),
    methodVersion: z.string().nullable(),
  }),
});

/** `GetOverlapPlan` (15 ImportItems). */
export const GetOverlapPlan = queryDescriptor({
  name: 'quality.GetOverlapPlan',
  input: z.object({ engagementId: uuid, itemIds: z.array(uuid).min(1).max(1000) }),
  output: z.array(z.object({ itemId: uuid, authorings: z.number().int().positive(), overlap: z.boolean() })),
});

/** `GetGoldInjection` (15 ReserveNextBrief). */
export const GetGoldInjection = queryDescriptor({
  name: 'quality.GetGoldInjection',
  input: z.object({ engagementId: uuid, practitionerId: uuid, reservationKey: z.string().min(1).max(200) }),
  output: z.object({ serve: z.boolean(), goldItemId: uuid.nullable(), itemId: uuid.nullable() }),
});

/** `GetCeilingEligibility` (15 ceiling brief reservation). */
export const GetCeilingEligibility = queryDescriptor({
  name: 'quality.GetCeilingEligibility',
  input: z.object({ practitionerId: uuid, itemId: uuid, fieldId: uuid }),
  output: z.object({ eligible: z.boolean(), reason: z.enum(['ok', 'not_qualified', 'authored_or_reviewed', 'share_cap']) }),
});

/**
 * `ListGoldItemWorkItems` (16 §5.2 via `35` R-070; 15 `RefreshGoldCheckPool`, `35` R-047).
 *
 * A gold item id and the id of the work item it holds a reference verdict for are two different id spaces:
 * `quality.gold_items.id` names the reference, `quality.gold_items.item_id` names 15's copy of the content. The
 * only place the mapping exists is 16's schema, and 15 may not read `quality.*` (`00` §4, enforced by the
 * module-boundary lint), so `quality.gold_item.retired` (payload `gold_item_id, reason, decision_record_id`,
 * 16 §5.3) cannot be acted on without asking 16. This is that question, and nothing else: no reference values,
 * no rationale, no adjudication — those stay behind `GetGoldSets`, which is staff-scoped.
 */
export const ListGoldItemWorkItems = queryDescriptor({
  name: 'quality.ListGoldItemWorkItems',
  input: z.object({ goldItemIds: z.array(uuid).min(1).max(500) }),
  output: z.array(z.object({ goldItemId: uuid, itemId: uuid, goldSetVersionId: uuid, status: z.string() })),
});

/** `GetReviewOutcomesForAttempt` (12 IssueQualificationResult, E-14, A-03). */
export const GetReviewOutcomesForAttempt = queryDescriptor({
  name: 'quality.GetReviewOutcomesForAttempt',
  input: z.object({ submissionIds: z.array(uuid).min(1).max(200) }),
  output: z.array(z.object({ submissionId: uuid, reviewId: uuid, decision: z.string(), band: z.string().nullable(), outcomeType: z.string().nullable(), decidedAt: instant, issues: z.array(z.object({ clauseId: uuid, categoryKey: z.string(), severity: z.string() })) })),
});

/** `GetMethod` (M-33, M-21, L-11): public method note. */
export const GetMethod = queryDescriptor({
  name: 'quality.GetMethod',
  input: z.object({ methodKey: z.string().default('AGR') }),
  output: z.object({
    active: z.object({ methodVersionId: uuid, methodKey: z.string(), versionNo: z.number().int(), specSha256: z.string(), spec: z.record(z.string(), z.unknown()), plainSummary: z.string(), activatedAt: instant.nullable() }).nullable(),
    history: z.array(z.object({ methodVersionId: uuid, versionNo: z.number().int(), status: z.string(), activatedAt: instant.nullable() })),
  }),
});

/** `GetRefereeEligibilityForField` (12, 19; A-05). */
export const GetRefereeEligibilityForField = queryDescriptor({
  name: 'quality.GetRefereeEligibilityForField',
  input: z.object({ fieldId: uuid }),
  output: z.object({ activeReferees: z.number().int() }),
});

/** `GetRecordReviewFacts` (19 Record entries, E-35). */
export const GetRecordReviewFacts = queryDescriptor({
  name: 'quality.GetRecordReviewFacts',
  input: z.object({ practitionerId: uuid, engagementId: uuid.optional() }),
  output: z.object({
    decisiveReviews: z.number().int(),
    bands: z.record(z.string(), z.number().int()),
    challenges: z.object({ decided: z.number().int(), revised: z.number().int(), overturned: z.number().int() }),
    refereeActivity: z.object({ reviews: z.number().int(), challengeDecisions: z.number().int(), adjudications: z.number().int() }),
  }),
});

/** `GetLevelCriteriaFacts` (19 record.evaluate_level_criteria). */
export const GetLevelCriteriaFacts = queryDescriptor({
  name: 'quality.GetLevelCriteriaFacts',
  input: z.object({ practitionerId: uuid, fieldId: uuid }),
  output: z.object({
    goldAccuracy: z.object({ matches: z.number().int(), scored: z.number().int() }),
    firstReviewAcceptance: z.object({ accepted: z.number().int(), reviewed: z.number().int() }),
    bandMedian: z.enum(QUALITY_BANDS).nullable(),
    latestCalibrationOutcome: z.string().nullable(),
  }),
});

/** `ListDeliverableVerdicts` (21 batch preparation and supersession, 35 R-041). */
export const ListDeliverableVerdicts = queryDescriptor({
  name: 'quality.ListDeliverableVerdicts',
  input: z.object({ projectId: uuid, cutoffAt: instant, limit: z.number().int().min(1).max(50000).default(50000) }),
  output: z.array(
    z.object({
      itemVerdictId: uuid,
      itemId: uuid,
      versionNo: z.number().int(),
      howReached: z.string(),
      standardVersionId: uuid,
      briefType: z.string().nullable(),
      verdict: z.record(z.string(), z.unknown()),
      sourceSubmissionIds: z.array(uuid),
      finalisedReason: z.string(),
      finalisedAt: instant,
      authenticityConfirmed: z.boolean(),
    }),
  ),
});

/** `ListRefereeRelationships` (18 ComputeConflictExclusions, 24 Advocate assignment; 35 R-085). */
export const ListRefereeRelationships = queryDescriptor({
  name: 'quality.ListRefereeRelationships',
  input: z.object({ practitionerId: uuid, sinceDays: z.number().int().min(1).max(3650).default(365) }),
  output: z.array(z.object({ refereePractitionerId: uuid, authorPractitionerId: uuid, kind: z.enum(['decisive_review', 'challenge_decision']), lastAt: instant })),
});

/** `ListOpenChallenges` (18, 24; 35 R-085). */
export const ListOpenChallenges = queryDescriptor({
  name: 'quality.ListOpenChallenges',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ challengeId: uuid, ref: z.string(), role: z.enum(['challenger', 'subject_referee', 'second_referee']), status: z.string(), submittedAt: instant.nullable() })),
});

/**
 * `CountAcceptedSubmissions` (14 referral eligibility and qualification, 35 R-070): how many of this practitioner's
 * submissions a Referee accepted — decisive, decided reviews banded `meets` or `exceeds`. System only (14 calls it
 * for `CreateReferralLink` and `QualifyReferral`); a count, never the reviews themselves.
 */
export const CountAcceptedSubmissions = queryDescriptor({
  name: 'quality.CountAcceptedSubmissions',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ count: z.number().int().min(0) }),
});

/** `ExportPractitionerData` (10 exporter registry, 34 §9.4, 35 R-125). */
export const ExportPractitionerData = queryDescriptor({
  name: 'quality.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ module: z.literal('quality'), parts: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) }),
});

export const queryDescriptors = [
  GetReviewWorkspace, GetRefereeQueue, GetReviewRecord, GetReviewDetail, GetChallenge, GetChallengeQueue, GetCalibrationResults,
  GetQaOverview, GetRefereeRoster, GetGoldSets, GetInvestigations, GetPilot, GetQualityDashboard, GetPerformanceTables, GetSample,
  ListLabIssues, GetLabIssue, GetQualityHeadline, GetBatchQualitySummary, GetOverlapPlan, GetGoldInjection, GetCeilingEligibility,
  ListGoldItemWorkItems, GetReviewOutcomesForAttempt, GetMethod, GetRefereeEligibilityForField, GetRecordReviewFacts, GetLevelCriteriaFacts,
  ListDeliverableVerdicts, ListRefereeRelationships, ListOpenChallenges, CountAcceptedSubmissions, ExportPractitionerData,
] as const;
