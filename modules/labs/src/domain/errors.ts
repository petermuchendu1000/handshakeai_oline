/**
 * LABS error codes (13 §5.1 "Errors" column, plus the guard codes the labs triggers raise). Commands return these
 * through `labsFail(reason, details)`; the UI maps each to a catalogue message `errors.LABS.<REASON>` (00 §11, §13).
 * `forbidden` for a cross-tenant object is answered as 404 by the caller (13 §5.1 preamble).
 */
import { appError, err, type AppError, type ErrorCategory, type Result } from '@pantheons/kernel';

export const LABS_ERRORS = {
  // generic
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  INVALID_TRANSITION: 'conflict',
  FORBIDDEN: 'forbidden',
  DEPENDENCY_UNAVAILABLE: 'dependency',
  // 5.1.1 leads and tenant
  BOT_CHECK_FAILED: 'validation',
  LEAD_RATE_LIMITED: 'rate_limited',
  LEAD_NOT_FOUND: 'not_found',
  LEAD_NOT_CONVERTIBLE: 'precondition',
  TENANT_DOMAIN_EXISTS: 'precondition',
  CLIENT_NAME_NOT_PERMITTED: 'precondition',
  ORG_HAS_OPEN_PROJECTS: 'precondition',
  ORG_NOT_ACTIVE: 'precondition',
  // 5.1.2 scoping and projects
  SCOPE_NOT_EDITABLE: 'precondition',
  DPA_REQUIRED: 'precondition',
  SCOPE_INCOMPLETE: 'precondition',
  CODE_NAME_TAKEN: 'conflict',
  PHASE_TRANSITION_INVALID: 'conflict',
  PHASE_GUARD_FAILED: 'precondition',
  PAUSE_ALREADY_ACTIVE: 'precondition',
  NOT_PAUSED: 'precondition',
  PROJECT_HAS_SIGNED_SOW: 'precondition',
  // 5.1.3 SOWs
  SOW_VERSION_OPEN: 'conflict',
  SOW_IMMUTABLE: 'conflict',
  SOW_TRANSITION_INVALID: 'conflict',
  SOW_LINT_FAILED: 'precondition',
  SOW_REQUIRED_CLAUSE_MISSING: 'precondition',
  WIND_DOWN_ESTIMATE_REQUIRED: 'precondition',
  NOTICE_DAYS_BELOW_MINIMUM: 'precondition',
  SOW_NOT_SENT: 'precondition',
  REAUTH_REQUIRED: 'unauthenticated',
  SIGNATURE_HASH_MISMATCH: 'conflict',
  SIGNER_NOT_AUTHORISED: 'forbidden',
  COUNTERSIGN_BEFORE_LAB: 'precondition',
  ENVELOPE_HASH_MISMATCH: 'precondition',
  EXECUTED_COPY_MISMATCH: 'precondition',
  SOW_ALREADY_SIGNED: 'precondition',
  SOW_SIGNATURES_INCOMPLETE: 'precondition',
  COMMENT_IMMUTABLE: 'conflict',
  // 5.1.4 Standards, releases, training
  STANDARD_DRAFT_OPEN: 'conflict',
  STANDARD_VERSION_IMMUTABLE: 'conflict',
  STANDARD_VERSION_TRANSITION_INVALID: 'conflict',
  STANDARD_IMMUTABLE: 'conflict',
  STANDARD_STRUCTURE_INVALID: 'precondition',
  APPROVAL_HASH_STALE: 'conflict',
  APPROVALS_MISSING: 'precondition',
  GRACE_BELOW_MINIMUM: 'precondition',
  SAME_PERSON_APPROVAL: 'precondition',
  RETRAINING_MODULE_MISSING: 'precondition',
  URGENT_REQUIRES_LEGAL: 'precondition',
  REASON_LINT_FAILED: 'precondition',
  RELEASE_ALREADY_EFFECTIVE: 'precondition',
  RELEASE_TRANSITION_INVALID: 'conflict',
  RELEASE_IMMUTABLE: 'conflict',
  RULE_GRACE_CLOCK_UNAVAILABLE: 'precondition',
  STANDARD_IN_USE: 'precondition',
  TRAINING_ESTIMATE_REQUIRED: 'precondition',
  TRAINING_IN_PROGRESS: 'precondition',
  TRAINING_MODULE_IMMUTABLE: 'conflict',
  TRAINING_MODULE_VERSION_CLOSED: 'precondition',
  TRAINING_MODULE_TRANSITION_INVALID: 'conflict',
  // 5.1.5 workflow, engagements and notices
  WORKFLOW_INVALID: 'precondition',
  WORKFLOW_IMMUTABLE: 'conflict',
  WORKFLOW_TRANSITION_INVALID: 'conflict',
  WORKFLOW_CHANGE_REQUIRES_DR: 'precondition',
  FEATURE_DISABLED: 'precondition',
  RATE_BELOW_PUBLISHED_METHOD: 'precondition',
  SECTOR_LABEL_REQUIRED: 'precondition',
  PROCTORING_NOT_ALLOWED: 'precondition',
  PROTECTED_TERMS_INCOMPLETE: 'precondition',
  COUNTRY_NOT_ELIGIBLE: 'precondition',
  LISTING_FACTS_INCOMPLETE: 'precondition',
  LISTING_IMMUTABLE: 'conflict',
  LISTING_TRANSITION_INVALID: 'conflict',
  ENGAGEMENT_NOT_OPENABLE: 'precondition',
  ENGAGEMENT_TRANSITION_INVALID: 'conflict',
  TERMS_CHANGE_NOT_ALLOWED: 'precondition',
  TERMS_LOCKED: 'conflict',
  RATE_DECREASE_FORBIDDEN: 'precondition',
  RATE_UNIT_CHANGE_REQUIRES_NEW_ENGAGEMENT: 'precondition',
  RATE_INCREASE_REQUIRES_NOTICE: 'precondition',
  WIND_DOWN_BILLING_MISMATCH: 'precondition',
  TIMELINE_SHORTENING_IS_ENDING: 'precondition',
  HOURS_REDUCTION_IS_PARTIAL_ENDING: 'precondition',
  NOTICE_TOO_SHORT: 'precondition',
  NOTICE_ALREADY_EFFECTIVE: 'precondition',
  NOTICE_IMMUTABLE: 'conflict',
  NOTICE_TRANSITION_INVALID: 'conflict',
  NOTICE_NOT_ACKNOWLEDGEABLE: 'precondition',
  // 5.1.6 billing
  MILESTONE_NOT_IN_SOW: 'precondition',
  NOTHING_TO_INVOICE: 'precondition',
  BILLING_ACCOUNT_INCOMPLETE: 'precondition',
  INVOICE_TOTALS_INCONSISTENT: 'precondition',
  INVOICE_TRANSITION_INVALID: 'conflict',
  INVOICE_IMMUTABLE: 'conflict',
  INVOICE_NOT_PAYABLE: 'precondition',
  INVOICE_CURRENCY_MISMATCH: 'precondition',
  OVERPAYMENT: 'precondition',
  INVOICE_HAS_PAYMENTS: 'precondition',
  USAGE_ALREADY_BILLED: 'conflict',
  USAGE_RELEASE_INVALID: 'conflict',
  USAGE_SOURCE_UNRESOLVED: 'dependency',
  USAGE_NOT_BILLABLE: 'precondition',
  WIND_DOWN_NOT_BILLABLE: 'precondition',
  PRICE_MISSING: 'precondition',
} as const satisfies Record<string, ErrorCategory>;

export type LabsReason = keyof typeof LABS_ERRORS;
export type LabsErrorCode = `LABS.${LabsReason}`;

export function isLabsReason(value: string): value is LabsReason {
  return Object.hasOwn(LABS_ERRORS, value);
}

export function labsError(reason: LabsReason, details?: Record<string, unknown>): AppError {
  return appError({ code: `LABS.${reason}`, category: LABS_ERRORS[reason], ...(details !== undefined ? { details } : {}) });
}

export function labsFail(reason: LabsReason, details?: Record<string, unknown>): Result<never> {
  return err(labsError(reason, details));
}

/** Every documented code, for command `errors` declarations. */
export const labsCodes = (...reasons: LabsReason[]): `LABS.${string}`[] => reasons.map((r) => `LABS.${r}` as const);
