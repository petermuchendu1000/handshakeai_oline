/**
 * Pay error codes (17 §5.1 "Errors" column, §4.2, §4.4). Commands return these through `fail(...)`; pages map
 * each to a catalogue message `errors.PAY.<REASON>` (00 §11, §13).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const PAY_ERRORS = {
  notFound: { code: 'PAY.NOT_FOUND', category: 'not_found' },
  forbidden: { code: 'PAY.FORBIDDEN', category: 'forbidden' },
  validation: { code: 'PAY.VALIDATION', category: 'validation' },
  conflict: { code: 'PAY.CONFLICT', category: 'conflict' },
  rateLimited: { code: 'PAY.RATE_LIMITED', category: 'rate_limited' },
  dependency: { code: 'PAY.DEPENDENCY', category: 'dependency' },
  notConfigured: { code: 'PAY.NOT_CONFIGURED', category: 'precondition' },
  transitionInvalid: { code: 'PAY.TRANSITION_INVALID', category: 'conflict' },
  rateBelowLock: { code: 'PAY.RATE_BELOW_LOCK', category: 'internal' },
  rateCardMissing: { code: 'PAY.RATE_CARD_MISSING', category: 'precondition' },
  methodNotPublished: { code: 'PAY.METHOD_NOT_PUBLISHED', category: 'precondition' },
  noOpenCycle: { code: 'PAY.NO_OPEN_CYCLE', category: 'precondition' },
  periodNotOpen: { code: 'PAY.PERIOD_NOT_OPEN', category: 'precondition' },
  lineNotSupersedable: { code: 'PAY.LINE_NOT_SUPERSEDABLE', category: 'conflict' },
  negativeAdjustmentRequiresFraudFinding: { code: 'PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING', category: 'precondition' },
  secondApproverRequired: { code: 'PAY.SECOND_APPROVER_REQUIRED', category: 'precondition' },
  secondReviewerRequired: { code: 'PAY.SECOND_REVIEWER_REQUIRED', category: 'precondition' },
  debitExceedsUnpaidBalance: { code: 'PAY.DEBIT_EXCEEDS_UNPAID_BALANCE', category: 'precondition' },
  holdRequiresCase: { code: 'PAY.HOLD_REQUIRES_CASE', category: 'precondition' },
  lineAlreadyHeld: { code: 'PAY.LINE_ALREADY_HELD', category: 'conflict' },
  lineInApprovedRun: { code: 'PAY.LINE_IN_APPROVED_RUN', category: 'conflict' },
  forfeitRequiresFraudFinding: { code: 'PAY.FORFEIT_REQUIRES_FRAUD_FINDING', category: 'precondition' },
  forfeitAppealPending: { code: 'PAY.FORFEIT_APPEAL_PENDING', category: 'precondition' },
  holdOutsideSla: { code: 'PAY.HOLD_OUTSIDE_SLA', category: 'precondition' },
  runInputsChanged: { code: 'PAY.RUN_INPUTS_CHANGED', category: 'conflict' },
  runChecksFailed: { code: 'PAY.RUN_CHECKS_FAILED', category: 'precondition' },
  runHasBlockingExceptions: { code: 'PAY.RUN_HAS_BLOCKING_EXCEPTIONS', category: 'precondition' },
  payoutsPaused: { code: 'PAY.PAYOUTS_PAUSED', category: 'precondition' },
  payoutMethodFrozen: { code: 'PAY.PAYOUT_METHOD_FROZEN', category: 'precondition' },
  payoutMethodNotEligible: { code: 'PAY.PAYOUT_METHOD_NOT_ELIGIBLE', category: 'precondition' },
  retriesExhausted: { code: 'PAY.RETRIES_EXHAUSTED', category: 'precondition' },
  reviewWindowClosed: { code: 'PAY.REVIEW_WINDOW_CLOSED', category: 'precondition' },
  disputeWindowClosed: { code: 'PAY.DISPUTE_WINDOW_CLOSED', category: 'precondition' },
  noContractingEntity: { code: 'PAY.NO_CONTRACTING_ENTITY', category: 'precondition' },
  railNotAvailable: { code: 'PAY.RAIL_NOT_AVAILABLE', category: 'precondition' },
  lastMethodWithPayOwed: { code: 'PAY.LAST_METHOD_WITH_PAY_OWED', category: 'precondition' },
  methodLintFailed: { code: 'PAY.METHOD_LINT_FAILED', category: 'validation' },
  methodWouldLowerLockedRate: { code: 'PAY.METHOD_WOULD_LOWER_LOCKED_RATE', category: 'precondition' },
  parameterSnapshotStale: { code: 'PAY.PARAMETER_SNAPSHOT_STALE', category: 'precondition' },
  entryAlreadyReversed: { code: 'PAY.ENTRY_ALREADY_REVERSED', category: 'conflict' },
  periodHasExceptions: { code: 'PAY.PERIOD_HAS_EXCEPTIONS', category: 'precondition' },
  closureBlockedWhileOwed: { code: 'PAY.CLOSURE_BLOCKED_WHILE_OWED', category: 'precondition' },
  statementRequired: { code: 'PAY.STATEMENT_REQUIRED', category: 'precondition' },
  publicationPaused: { code: 'PAY.STATEMENT_PUBLICATION_PAUSED', category: 'precondition' },
  webhookSignatureInvalid: { code: 'PAY.WEBHOOK_SIGNATURE_INVALID', category: 'unauthenticated' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type PayErrorName = keyof typeof PAY_ERRORS;
export const PAY_ERROR_CODES = Object.values(PAY_ERRORS).map((e) => e.code);
