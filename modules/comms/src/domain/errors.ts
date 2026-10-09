/**
 * COMMS error codes (22 §5.1 "Errors" column). Commands return them through `fail(...)`; the UI renders the catalogue
 * text `errors.COMMS.<REASON>` (00 §11, §13).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const COMMS_ERRORS = {
  templateMissing: { code: 'COMMS.TEMPLATE_MISSING', category: 'dependency' },
  factsUnavailable: { code: 'COMMS.FACTS_UNAVAILABLE', category: 'dependency' },
  recipientsUnavailable: { code: 'COMMS.RECIPIENTS_UNAVAILABLE', category: 'dependency' },
  budgetExhausted: { code: 'COMMS.BUDGET_EXHAUSTED', category: 'internal' },
  providerUnavailable: { code: 'COMMS.PROVIDER_UNAVAILABLE', category: 'dependency' },
  notDraft: { code: 'COMMS.NOT_DRAFT', category: 'conflict' },
  notInReview: { code: 'COMMS.NOT_IN_REVIEW', category: 'conflict' },
  lintErrors: { code: 'COMMS.LINT_ERRORS', category: 'precondition' },
  approverIneligible: { code: 'COMMS.APPROVER_INELIGIBLE', category: 'forbidden' },
  gateUnknown: { code: 'COMMS.GATE_UNKNOWN', category: 'precondition' },
  warningsNoteRequired: { code: 'COMMS.WARNINGS_NOTE_REQUIRED', category: 'validation' },
  templateInUse: { code: 'COMMS.TEMPLATE_IN_USE', category: 'precondition' },
  testRecipientNotSelf: { code: 'COMMS.TEST_RECIPIENT_NOT_SELF', category: 'forbidden' },
  notFound: { code: 'COMMS.NOT_FOUND', category: 'not_found' },
  notManuallyResolvable: { code: 'COMMS.NOT_MANUALLY_RESOLVABLE', category: 'precondition' },
  channelLocked: { code: 'COMMS.CHANNEL_LOCKED', category: 'precondition' },
  channelUnverified: { code: 'COMMS.CHANNEL_UNVERIFIED', category: 'precondition' },
  cannotUnsubscribeRights: { code: 'COMMS.CANNOT_UNSUBSCRIBE_RIGHTS', category: 'precondition' },
  tokenInvalid: { code: 'COMMS.TOKEN_INVALID', category: 'validation' },
  urlNotAllowed: { code: 'COMMS.URL_NOT_ALLOWED', category: 'validation' },
  endpointLimit: { code: 'COMMS.ENDPOINT_LIMIT', category: 'precondition' },
  verifyFailed: { code: 'COMMS.VERIFY_FAILED', category: 'dependency' },
  invalidState: { code: 'COMMS.INVALID_STATE', category: 'conflict' },
  stale: { code: 'COMMS.STALE', category: 'conflict' },
  timeZoneInvalid: { code: 'COMMS.TIME_ZONE_INVALID', category: 'validation' },
  replayTooOld: { code: 'COMMS.REPLAY_TOO_OLD', category: 'precondition' },
  flagOff: { code: 'COMMS.CHANNEL_NOT_AVAILABLE', category: 'precondition' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type CommsErrorName = keyof typeof COMMS_ERRORS;
