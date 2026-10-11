/**
 * Module 26's error catalogue (26 §5.1 "Errors", prefixed `PLATFORM.`), and the translation of the database
 * guards' exceptions into Results. Pure: no I/O.
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export interface PlatformError {
  readonly code: ErrorCode;
  readonly category: ErrorCategory;
}

function e(code: string, category: ErrorCategory): PlatformError {
  return { code: `PLATFORM.${code}` as ErrorCode, category };
}

export const PLATFORM_ERRORS = {
  // Events, jobs and the edge
  eventSchemaInvalid: e('EVENT_SCHEMA_INVALID', 'validation'),
  piiInEvent: e('PII_IN_EVENT', 'validation'),
  nothingToReplay: e('NOTHING_TO_REPLAY', 'precondition'),
  jobUnknown: e('JOB_UNKNOWN', 'not_found'),
  releasePreflightFailed: e('RELEASE_PREFLIGHT_FAILED', 'precondition'),
  releaseSyncFailed: e('RELEASE_SYNC_FAILED', 'precondition'),
  twoPersonRequired: e('TWO_PERSON_REQUIRED', 'precondition'),
  idempotencyKeyReused: e('IDEMPOTENCY_KEY_REUSED', 'validation'),
  idempotencyScopeInvalid: e('IDEMPOTENCY_SCOPE_INVALID', 'validation'),
  conflict: e('CONFLICT', 'conflict'),
  notFound: e('NOT_FOUND', 'not_found'),
  // Audit
  auditDetailsInvalid: e('AUDIT_DETAILS_INVALID', 'validation'),
  exportRangeTooLarge: e('EXPORT_RANGE_TOO_LARGE', 'validation'),
  // Files
  fileTypeNotAllowed: e('FILE_TYPE_NOT_ALLOWED', 'validation'),
  fileTooLarge: e('FILE_TOO_LARGE', 'validation'),
  uploadMissing: e('UPLOAD_MISSING', 'precondition'),
  fileNotAvailable: e('FILE_NOT_AVAILABLE', 'conflict'),
  // Retention
  categoryUnknown: e('CATEGORY_UNKNOWN', 'not_found'),
  noticeTooShort: e('NOTICE_TOO_SHORT', 'precondition'),
  // Clocks
  definitionMissing: e('DEFINITION_MISSING', 'precondition'),
  clockAlreadyOpen: e('CLOCK_ALREADY_OPEN', 'conflict'),
  parameterMissing: e('PARAMETER_MISSING', 'precondition'),
  calendarIncomplete: e('CALENDAR_INCOMPLETE', 'precondition'),
  clockOwnerMismatch: e('CLOCK_OWNER_MISMATCH', 'forbidden'),
  pauseReasonNotAllowed: e('PAUSE_REASON_NOT_ALLOWED', 'precondition'),
  pauseRequiresDr: e('PAUSE_REQUIRES_DR', 'precondition'),
  extensionReasonNotAllowed: e('EXTENSION_REASON_NOT_ALLOWED', 'precondition'),
  notBreached: e('NOT_BREACHED', 'precondition'),
  noteContainsPersonalData: e('NOTE_CONTAINS_PERSONAL_DATA', 'validation'),
  signoffRequired: e('SIGNOFF_REQUIRED', 'precondition'),
  // Flags and configuration
  flagRulesInvalid: e('FLAG_RULES_INVALID', 'validation'),
  commitmentParameterIn25: e('COMMITMENT_PARAMETER_IN_25', 'validation'),
  valueInvalid: e('VALUE_INVALID', 'validation'),
  selfApproval: e('SELF_APPROVAL', 'precondition'),
  // Search, analytics, incidents, security
  searchDocInvalid: e('SEARCH_DOC_INVALID', 'validation'),
  componentUnknown: e('COMPONENT_UNKNOWN', 'validation'),
  maintenanceOverlapsPayRun: e('MAINTENANCE_OVERLAPS_PAY_RUN', 'precondition'),
  cannotAcceptCritical: e('CANNOT_ACCEPT_CRITICAL', 'precondition'),
  signingProbeFailed: e('SIGNING_PROBE_FAILED', 'dependency'),
  dependencyUnavailable: e('DEPENDENCY_UNAVAILABLE', 'dependency'),
} as const satisfies Record<string, PlatformError>;

/** Every documented code, for a command's `errors` list. */
export const PLATFORM_ERROR_CODES = Object.values(PLATFORM_ERRORS).map((x) => x.code);

const BY_CODE = new Map(Object.values(PLATFORM_ERRORS).map((x) => [x.code, x]));

/**
 * The kernel functions raise `PLATFORM.<CODE>: <detail>` (00 §11). Turns such a message back into the catalogue
 * entry so a refused kernel write is an expected outcome rather than a thrown bug.
 */
export function platformErrorFromDatabase(message: string): { code: ErrorCode; category: ErrorCategory; detail?: string } | null {
  const match = /^(PLATFORM\.[A-Z0-9_]+)(?::\s*(.*))?$/s.exec(message.split('\n')[0] ?? '');
  if (!match) return null;
  const code = match[1] as ErrorCode;
  const known = BY_CODE.get(code);
  const detail = match[2];
  return { code, category: known?.category ?? 'precondition', ...(detail ? { detail } : {}) };
}
