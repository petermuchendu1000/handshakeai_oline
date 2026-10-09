/**
 * Profile error codes (11 §5.1 "Errors" column). Commands return these through `fail(...)`; pages map each to the
 * catalogue message `errors.PROFILE.<REASON>` (00 §11, §13).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const PROFILE_ERRORS = {
  alreadyExists: { code: 'PROFILE.ALREADY_EXISTS', category: 'conflict' },
  notFound: { code: 'PROFILE.NOT_FOUND', category: 'not_found' },
  practitionerClosed: { code: 'PROFILE.PRACTITIONER_CLOSED', category: 'precondition' },
  staleVersion: { code: 'PROFILE.CONFLICT', category: 'conflict' },
  invalidTransition: { code: 'PROFILE.INVALID_TRANSITION', category: 'conflict' },
  // CV (E-02)
  cvTypeNotAllowed: { code: 'PROFILE.CV_TYPE_NOT_ALLOWED', category: 'validation' },
  cvTooLarge: { code: 'PROFILE.CV_TOO_LARGE', category: 'validation' },
  cvParseSchemaInvalid: { code: 'PROFILE.CV_PARSE_SCHEMA_INVALID', category: 'validation' },
  cvParseNotRetryable: { code: 'PROFILE.CV_PARSE_NOT_RETRYABLE', category: 'precondition' },
  cvParserTermsMissing: { code: 'PROFILE.CV_PARSER_TERMS_MISSING', category: 'internal' },
  headlineRequired: { code: 'PROFILE.HEADLINE_REQUIRED', category: 'validation' },
  fieldRequired: { code: 'PROFILE.FIELD_REQUIRED', category: 'validation' },
  fieldLocked: { code: 'PROFILE.FIELD_LOCKED', category: 'precondition' },
  fieldRetired: { code: 'PROFILE.FIELD_RETIRED', category: 'validation' },
  // Credentials (E-03, E-07, A-04)
  credentialDuplicate: { code: 'PROFILE.CREDENTIAL_DUPLICATE', category: 'conflict' },
  numberRequired: { code: 'PROFILE.NUMBER_REQUIRED', category: 'validation' },
  credentialTypeInactive: { code: 'PROFILE.CREDENTIAL_TYPE_INACTIVE', category: 'validation' },
  credentialWithdrawn: { code: 'PROFILE.CREDENTIAL_WITHDRAWN', category: 'precondition' },
  notNeedsAttention: { code: 'PROFILE.NOT_NEEDS_ATTENTION', category: 'precondition' },
  evidenceRequired: { code: 'PROFILE.EVIDENCE_REQUIRED', category: 'precondition' },
  methodRequired: { code: 'PROFILE.METHOD_REQUIRED', category: 'validation' },
  humanActorRequired: { code: 'PROFILE.HUMAN_ACTOR_REQUIRED', category: 'forbidden' },
  conflictExcluded: { code: 'PROFILE.CONFLICT_EXCLUDED', category: 'precondition' },
  referralPending: { code: 'PROFILE.REFERRAL_PENDING', category: 'conflict' },
  sameApprover: { code: 'PROFILE.SAME_APPROVER', category: 'precondition' },
  clockUnavailable: { code: 'PROFILE.CLOCK_UNAVAILABLE', category: 'dependency' },
  // Identity (E-06, A-04 identity tab)
  idvSessionOpen: { code: 'PROFILE.IDV_SESSION_OPEN', category: 'conflict' },
  idvAlreadyVerified: { code: 'PROFILE.IDV_ALREADY_VERIFIED', category: 'precondition' },
  idvAttemptsExhausted: { code: 'PROFILE.IDV_ATTEMPTS_EXHAUSTED', category: 'precondition' },
  idvSessionUnknown: { code: 'PROFILE.IDV_SESSION_UNKNOWN', category: 'not_found' },
  idvReviewOpen: { code: 'PROFILE.IDV_REVIEW_OPEN', category: 'conflict' },
  idvUnavailable: { code: 'PROFILE.IDV_UNAVAILABLE', category: 'dependency' },
  nameChangePending: { code: 'PROFILE.NAME_CHANGE_PENDING', category: 'conflict' },
  nameMismatch: { code: 'PROFILE.NAME_MISMATCH', category: 'precondition' },
  // Work authorisation (E-08)
  declarationRequired: { code: 'PROFILE.DECLARATION_REQUIRED', category: 'validation' },
  jurisdictionAnswersInvalid: { code: 'PROFILE.JURISDICTION_ANSWERS_INVALID', category: 'validation' },
  // Background checks (E-10, v1)
  consentRequired: { code: 'PROFILE.CONSENT_REQUIRED', category: 'validation' },
  backgroundChecksOff: { code: 'PROFILE.BACKGROUND_CHECKS_OFF', category: 'precondition' },
  // Availability and handle (E-04, E-47)
  timeZoneInvalid: { code: 'PROFILE.TIME_ZONE_INVALID', category: 'validation' },
  currencyInvalid: { code: 'PROFILE.CURRENCY_INVALID', category: 'validation' },
  pauseTooLong: { code: 'PROFILE.PAUSE_TOO_LONG', category: 'validation' },
  notPaused: { code: 'PROFILE.NOT_PAUSED', category: 'precondition' },
  handleTaken: { code: 'PROFILE.HANDLE_TAKEN', category: 'conflict' },
  handleReserved: { code: 'PROFILE.HANDLE_RESERVED', category: 'validation' },
  handleInvalid: { code: 'PROFILE.HANDLE_INVALID', category: 'validation' },
  pseudonymSpaceExhausted: { code: 'PROFILE.PSEUDONYM_SPACE_EXHAUSTED', category: 'internal' },
  // Taxonomy and registries
  taxonomySlugConflict: { code: 'PROFILE.TAXONOMY_SLUG_CONFLICT', category: 'conflict' },
  fieldInUse: { code: 'PROFILE.FIELD_IN_USE', category: 'precondition' },
  taxonomyDraftOpen: { code: 'PROFILE.TAXONOMY_DRAFT_OPEN', category: 'conflict' },
  adapterUnknown: { code: 'PROFILE.ADAPTER_UNKNOWN', category: 'validation' },
  // PII
  purposeRequired: { code: 'PROFILE.PURPOSE_REQUIRED', category: 'validation' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type ProfileErrorName = keyof typeof PROFILE_ERRORS;
