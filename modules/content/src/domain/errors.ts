/**
 * Content error codes (23 §5.1 "Errors" column; categories per 00 §11, guards are `precondition` unless stated).
 * Commands return these through `fail(...)`; pages render `errors.<CODE>` from the catalogue.
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

const e = <C extends ErrorCode>(code: C, category: ErrorCategory = 'precondition') => ({ code, category }) as const;

export const CONTENT_ERRORS = {
  notFound: e('CONTENT.NOT_FOUND', 'not_found'),
  forbidden: e('CONTENT.FORBIDDEN', 'forbidden'),
  conflict: e('CONTENT.CONFLICT', 'conflict'),
  validation: e('CONTENT.VALIDATION_FAILED', 'validation'),
  dependencyUnavailable: e('CONTENT.DEPENDENCY_UNAVAILABLE', 'dependency'),
  rateLimited: e('CONTENT.RATE_LIMITED', 'rate_limited'),
  invalidTransition: e('CONTENT.INVALID_TRANSITION', 'conflict'),

  // Sync and publishing (§5.1)
  manifestInvalid: e('CONTENT.MANIFEST_INVALID', 'validation'),
  approverUnknown: e('CONTENT.APPROVER_UNKNOWN'),
  routeTaken: e('CONTENT.ROUTE_TAKEN', 'conflict'),
  metricUnknown: e('CONTENT.METRIC_UNKNOWN'),
  consentInactive: e('CONTENT.CONSENT_INACTIVE'),
  gateUnknown: e('CONTENT.GATE_UNKNOWN'),
  lintFailed: e('CONTENT.LINT_FAILED', 'validation'),
  successorRequired: e('CONTENT.SUCCESSOR_REQUIRED'),
  outcomesStudyNotRetirable: e('CONTENT.OUTCOMES_STUDY_NOT_RETIRABLE'),
  redirectLoop: e('CONTENT.REDIRECT_LOOP', 'validation'),
  slugChangeRequiresRedirect: e('CONTENT.SLUG_CHANGE_REQUIRES_REDIRECT', 'validation'),

  // Legal hub (§3.3, §4.4)
  noticeTooShort: e('CONTENT.NOTICE_TOO_SHORT'),
  legalApproverRequired: e('CONTENT.LEGAL_APPROVER_REQUIRED', 'forbidden'),
  alreadyInForce: e('CONTENT.ALREADY_IN_FORCE', 'conflict'),
  pendingVersionExists: e('CONTENT.PENDING_VERSION_EXISTS', 'conflict'),
  versionNotAcceptable: e('CONTENT.VERSION_NOT_ACCEPTABLE'),
  legalTextUnavailable: e('CONTENT.LEGAL_TEXT_UNAVAILABLE', 'dependency'),

  // Consents (§3.4)
  consentEvidenceRequired: e('CONTENT.CONSENT_EVIDENCE_REQUIRED', 'validation'),
  consentNotActive: e('CONTENT.CONSENT_NOT_ACTIVE', 'conflict'),
  consentSubjectMismatch: e('CONTENT.CONSENT_SUBJECT_MISMATCH', 'forbidden'),

  // Benchmarks (§3.6)
  nTooSmall: e('CONTENT.N_TOO_SMALL', 'validation'),
  ciInvalid: e('CONTENT.CI_INVALID', 'validation'),
  clientDataConsentRequired: e('CONTENT.CLIENT_DATA_CONSENT_REQUIRED'),
  methodUnpublished: e('CONTENT.METHOD_UNPUBLISHED'),
  sameApprover: e('CONTENT.SAME_APPROVER'),
  benchmarkFrozen: e('CONTENT.BENCHMARK_VERSION_FROZEN', 'conflict'),

  // Diligence and requests (§3.7, §3.9)
  statusLineMismatch: e('CONTENT.STATUS_LINE_MISMATCH'),
  ndaRequired: e('CONTENT.NDA_REQUIRED'),
  itemNotCurrent: e('CONTENT.ITEM_NOT_CURRENT'),
  questionnaireRequired: e('CONTENT.QUESTIONNAIRE_REQUIRED', 'validation'),
  declineReasonRequired: e('CONTENT.DECLINE_REASON_REQUIRED', 'validation'),

  // Press and Open Door (§3.10)
  noOptedInPractitioner: e('CONTENT.NO_OPTED_IN_PRACTITIONER'),

  // Subscriptions (§3.8)
  tokenInvalid: e('CONTENT.TOKEN_INVALID', 'validation'),
  botCheckFailed: e('CONTENT.BOT_CHECK_FAILED', 'validation'),
  /** The check could not be run at all (no provider configured, or the call failed): never an implicit pass. */
  botCheckUnavailable: e('CONTENT.BOT_CHECK_UNAVAILABLE', 'dependency'),
} as const;

export type ContentErrorKey = keyof typeof CONTENT_ERRORS;
