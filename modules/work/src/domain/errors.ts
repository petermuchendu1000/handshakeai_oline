/**
 * Work error codes (15 §4.2 endpoint table, §5.1 "Errors" column). Commands return these through `fail(...)`;
 * the UI maps each to a catalogue message `errors.WORK.<REASON>` (00 §11, §13). Codes raised by the database
 * guards (`WORK.PIN_IMMUTABLE`, `WORK.TIME_DECREMENT_FORBIDDEN`, …) are mapped by `infra/pg-errors.ts`.
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const WORK_ERRORS = {
  notFound: { code: 'WORK.NOT_FOUND', category: 'not_found' },
  forbidden: { code: 'WORK.FORBIDDEN', category: 'forbidden' },
  invalidTransition: { code: 'WORK.INVALID_TRANSITION', category: 'conflict' },
  // Reservation (§4.1, X12, I11)
  notEligible: { code: 'WORK.NOT_ELIGIBLE', category: 'precondition' },
  restricted: { code: 'WORK.RESTRICTED', category: 'precondition' },
  projectPaused: { code: 'WORK.PROJECT_PAUSED', category: 'precondition' },
  protectedOptInRequired: { code: 'WORK.PROTECTED_OPT_IN_REQUIRED', category: 'precondition' },
  protectedCapReached: { code: 'WORK.PROTECTED_CAP_REACHED', category: 'precondition' },
  rateUnresolved: { code: 'WORK.RATE_UNRESOLVED', category: 'precondition' },
  standardUnresolved: { code: 'WORK.STANDARD_UNRESOLVED', category: 'dependency' },
  restrictionsUnavailable: { code: 'WORK.RESTRICTIONS_UNAVAILABLE', category: 'dependency' },
  reservationExpired: { code: 'WORK.RESERVATION_EXPIRED', category: 'precondition' },
  poolExhausted: { code: 'WORK.POOL_EXHAUSTED', category: 'precondition' },
  // Drafts and lease (§4.2)
  leaseHeldElsewhere: { code: 'WORK.LEASE_HELD_ELSEWHERE', category: 'conflict' },
  leaseLost: { code: 'WORK.LEASE_LOST', category: 'conflict' },
  draftConflict: { code: 'WORK.DRAFT_CONFLICT', category: 'conflict' },
  answerInvalid: { code: 'WORK.ANSWER_INVALID', category: 'validation' },
  answerTooLarge: { code: 'WORK.ANSWER_TOO_LARGE', category: 'validation' },
  briefNotOpen: { code: 'WORK.BRIEF_NOT_OPEN', category: 'precondition' },
  // Work log (§4.5)
  sessionClosed: { code: 'WORK.SESSION_CLOSED', category: 'precondition' },
  eventTypeUnknown: { code: 'WORK.EVENT_TYPE_UNKNOWN', category: 'validation' },
  timeAddedExceedsGap: { code: 'WORK.TIME_ADDED_EXCEEDS_GAP', category: 'validation' },
  noteRequired: { code: 'WORK.NOTE_REQUIRED', category: 'validation' },
  processEventDisabled: { code: 'WORK.PROCESS_EVENT_DISABLED', category: 'precondition' },
  // Submit (§4.6)
  submissionInvalid: { code: 'WORK.SUBMISSION_INVALID', category: 'validation' },
  staleDraftHash: { code: 'WORK.STALE_DRAFT_HASH', category: 'conflict' },
  attestationRequired: { code: 'WORK.ATTESTATION_REQUIRED', category: 'validation' },
  offlineSubmissionImplausible: { code: 'WORK.OFFLINE_SUBMISSION_IMPLAUSIBLE', category: 'precondition' },
  // Problem reports and skips (§4.8)
  descriptionRequired: { code: 'WORK.DESCRIPTION_REQUIRED', category: 'validation' },
  notOnRoute: { code: 'WORK.NOT_ON_ROUTE', category: 'forbidden' },
  // Time corrections (§4.9)
  editWindowClosed: { code: 'WORK.EDIT_WINDOW_CLOSED', category: 'precondition' },
  correctionPending: { code: 'WORK.CORRECTION_PENDING', category: 'conflict' },
  conflictOfInterest: { code: 'WORK.CONFLICT_OF_INTEREST', category: 'forbidden' },
  reasonRequired: { code: 'WORK.REASON_REQUIRED', category: 'validation' },
  // Training (§3.9)
  moduleNotAvailable: { code: 'WORK.MODULE_NOT_AVAILABLE', category: 'precondition' },
  lessonsIncomplete: { code: 'WORK.LESSONS_INCOMPLETE', category: 'precondition' },
  // Configurations, plugins, imports (§3.2, §3.4, §3.5)
  configInvalid: { code: 'WORK.CONFIG_INVALID', category: 'validation' },
  configNotPublished: { code: 'WORK.CONFIG_NOT_PUBLISHED', category: 'precondition' },
  configChangeRequiresRelease: { code: 'WORK.CONFIG_CHANGE_REQUIRES_RELEASE', category: 'precondition' },
  clauseNotInStandard: { code: 'WORK.CLAUSE_NOT_IN_STANDARD', category: 'validation' },
  rendererUnresolved: { code: 'WORK.RENDERER_UNRESOLVED', category: 'precondition' },
  configsStillPublished: { code: 'WORK.CONFIGS_STILL_PUBLISHED', category: 'precondition' },
  pluginHashChanged: { code: 'WORK.PLUGIN_HASH_CHANGED', category: 'conflict' },
  importFileUnreadable: { code: 'WORK.IMPORT_FILE_UNREADABLE', category: 'validation' },
  itemChangedAfterImport: { code: 'WORK.ITEM_CHANGED_AFTER_IMPORT', category: 'conflict' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type WorkErrorName = keyof typeof WORK_ERRORS;
