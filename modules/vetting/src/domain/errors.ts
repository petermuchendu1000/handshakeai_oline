/**
 * Vetting error codes (12 §5.1 "Errors" columns). Commands return these through `fail(...)`; the UI maps each to the
 * catalogue message `errors.VETTING.<REASON>` (00 §11, §13). Codes marked "[decided in build]" are not in the
 * module document's tables and are reported.
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const VETTING_ERRORS = {
  targetClosed: { code: 'VETTING.TARGET_CLOSED', category: 'precondition' },
  agreementVersionStale: { code: 'VETTING.AGREEMENT_VERSION_STALE', category: 'precondition' },
  linkedinOrDeclarationRequired: { code: 'VETTING.LINKEDIN_OR_DECLARATION_REQUIRED', category: 'validation' },
  rateLimited: { code: 'VETTING.RATE_LIMITED', category: 'rate_limited' },
  alreadyApplied: { code: 'VETTING.ALREADY_APPLIED', category: 'conflict' },
  c1StepTemplateInvalid: { code: 'VETTING.C1_STEP_TEMPLATE_INVALID', category: 'internal' },
  c1UnpaidStepOverThreshold: { code: 'VETTING.C1_UNPAID_STEP_OVER_THRESHOLD', category: 'internal' },
  invalidState: { code: 'VETTING.INVALID_STATE', category: 'conflict' },
  notFound: { code: 'VETTING.NOT_FOUND', category: 'not_found' },
  assigneeNotFieldQualified: { code: 'VETTING.ASSIGNEE_NOT_FIELD_QUALIFIED', category: 'precondition' },
  actorExcludedByConflict: { code: 'VETTING.ACTOR_EXCLUDED_BY_CONFLICT', category: 'forbidden' },
  oneItemPerRequest: { code: 'VETTING.ONE_ITEM_PER_REQUEST', category: 'validation' },
  deciderNotFieldQualified: { code: 'VETTING.DECIDER_NOT_FIELD_QUALIFIED', category: 'precondition' },
  requestedItemMissing: { code: 'VETTING.REQUESTED_ITEM_MISSING', category: 'validation' },
  draftExists: { code: 'VETTING.DRAFT_EXISTS', category: 'conflict' },
  panelAtCapacity: { code: 'VETTING.PANEL_AT_CAPACITY', category: 'precondition' },
  evidencePending: { code: 'VETTING.EVIDENCE_PENDING', category: 'precondition' },
  reasonRequired: { code: 'VETTING.REASON_REQUIRED', category: 'precondition' },
  whatWouldChangeRequired: { code: 'VETTING.WHAT_WOULD_CHANGE_REQUIRED', category: 'precondition' },
  bandMismatch: { code: 'VETTING.BAND_MISMATCH', category: 'precondition' },
  previewStale: { code: 'VETTING.PREVIEW_STALE', category: 'precondition' },
  tsCosignRequired: { code: 'VETTING.TS_COSIGN_REQUIRED', category: 'precondition' },
  samePersonCannotApprove: { code: 'VETTING.SAME_PERSON_CANNOT_APPROVE', category: 'precondition' },
  commentRequired: { code: 'VETTING.COMMENT_REQUIRED', category: 'validation' },
  bulkLimitExceeded: { code: 'VETTING.BULK_LIMIT_EXCEEDED', category: 'validation' },
  remedyTargetUnknown: { code: 'VETTING.REMEDY_TARGET_UNKNOWN', category: 'not_found' },
  rateCardRequired: { code: 'VETTING.RATE_CARD_REQUIRED', category: 'precondition' },
  standardVersionNotLive: { code: 'VETTING.STANDARD_VERSION_NOT_LIVE', category: 'precondition' },
  criteriaInvalid: { code: 'VETTING.CRITERIA_INVALID', category: 'validation' },
  /** [decided in build] D-72 publish guard (12 §5.1 PublishQualificationVersion names the rule, not a code). */
  proctoringNotAllowed: { code: 'VETTING.PROCTORING_NOT_ALLOWED', category: 'precondition' },
  attemptsInFlight: { code: 'VETTING.ATTEMPTS_IN_FLIGHT', category: 'precondition' },
  engagementNotFound: { code: 'VETTING.ENGAGEMENT_NOT_FOUND', category: 'not_found' },
  bandSchemeInvalid: { code: 'VETTING.BAND_SCHEME_INVALID', category: 'validation' },
  qualificationRetired: { code: 'VETTING.QUALIFICATION_RETIRED', category: 'precondition' },
  attemptsExhausted: { code: 'VETTING.ATTEMPTS_EXHAUSTED', category: 'precondition' },
  cooloffActive: { code: 'VETTING.COOLOFF_ACTIVE', category: 'precondition' },
  attemptAlreadyOpen: { code: 'VETTING.ATTEMPT_ALREADY_OPEN', category: 'conflict' },
  restricted: { code: 'VETTING.RESTRICTED', category: 'forbidden' },
  briefsOutstanding: { code: 'VETTING.BRIEFS_OUTSTANDING', category: 'precondition' },
  attestationRequired: { code: 'VETTING.ATTESTATION_REQUIRED', category: 'validation' },
  reworkOnQualification: { code: 'VETTING.REWORK_ON_QUALIFICATION', category: 'internal' },
  graderNotFieldQualified: { code: 'VETTING.GRADER_NOT_FIELD_QUALIFIED', category: 'precondition' },
  notGraded: { code: 'VETTING.NOT_GRADED', category: 'precondition' },
  criterionReasonRequired: { code: 'VETTING.CRITERION_REASON_REQUIRED', category: 'validation' },
  bandOverrideReasonRequired: { code: 'VETTING.BAND_OVERRIDE_REASON_REQUIRED', category: 'validation' },
  sourceDrRequired: { code: 'VETTING.SOURCE_DR_REQUIRED', category: 'precondition' },
  formatUnavailable: { code: 'VETTING.FORMAT_UNAVAILABLE', category: 'precondition' },
  bookingUnknown: { code: 'VETTING.BOOKING_UNKNOWN', category: 'not_found' },
  recordingDeleted: { code: 'VETTING.RECORDING_DELETED', category: 'precondition' },
  aiAssistDisabled: { code: 'VETTING.AI_ASSIST_DISABLED', category: 'precondition' },
  aiOutputInvalid: { code: 'VETTING.AI_OUTPUT_INVALID', category: 'validation' },
  eligibilityReasonRequired: { code: 'VETTING.ELIGIBILITY_REASON_REQUIRED', category: 'validation' },
  /** A module this command reads from has not registered its query or answered with an unexpected shape (00 §11). */
  dependencyUnavailable: { code: 'VETTING.DEPENDENCY_UNAVAILABLE', category: 'dependency' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type VettingErrorName = keyof typeof VETTING_ERRORS;
export type VettingErrorCode = (typeof VETTING_ERRORS)[VettingErrorName]['code'];

export const ALL_VETTING_ERROR_CODES: readonly ErrorCode[] = Object.values(VETTING_ERRORS).map((e) => e.code);
