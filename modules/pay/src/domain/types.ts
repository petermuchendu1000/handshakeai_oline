/**
 * The value sets of 17 §2.2, in one place so domain rules, SQL and zod schemas name the same strings.
 */
export const LINE_TYPES = [
  'brief_time', 'brief_unit', 'overrun_top_up', 'qualification_time', 'training_time', 'calibration_time', 'review_time',
  'screening_time', 'standby_time', 'outage_credit', 'fixed_unit', 'protected_premium', 'wind_down', 'late_credit',
  'referral_bonus', 'adjustment_credit', 'adjustment_debit',
] as const;
export type LineType = (typeof LINE_TYPES)[number];

export const SOURCE_TYPES = [
  'work_session', 'brief', 'calibration_round', 'training_module', 'review', 'ending_notice', 'referral',
  'late_compensation', 'adjustment', 'hold_release', 'background_check', 'reference_letter', 'welfare_referral', 'contribution',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const LINE_STATUSES = ['submitted', 'accepted', 'held', 'released', 'included', 'paid', 'forfeited', 'carried_forward', 'superseded'] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];
export type LineEventType = LineStatus;

export const PAY_SUBJECTS = [
  'pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code', 'qualification', 'training', 'calibration',
  'referee_review', 'screening', 'standby', 'background_check', 'reference_letter', 'counselling_session', 'contribution',
] as const;
export type PaySubject = (typeof PAY_SUBJECTS)[number];

export const RATE_UNITS = ['hour', 'brief', 'item', 'review', 'module', 'unit'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

export const LEVELS = ['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead'] as const;
export type Level = (typeof LEVELS)[number];

export const BILLABLE_CLASSES = ['billable', 'non_billable', 'billed_at_cost', 'absorbed'] as const;
export type BillableClass = (typeof BILLABLE_CLASSES)[number];

export const RAILS = ['stripe_connect', 'stripe_global_payouts', 'wise'] as const;
export type Rail = (typeof RAILS)[number];

export const ATTEMPT_STATUSES = ['created', 'submitting', 'unknown', 'submitted', 'in_transit', 'paid', 'failed', 'returned', 'cancelled'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const ITEM_STATUSES = ['proposed', 'excluded', 'included', 'sending', 'in_transit', 'paid', 'failed', 'returned'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const RUN_STATUSES = ['draft', 'ready', 'approved', 'sending', 'sent', 'partially_failed', 'late', 'settled'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const FAILURE_CODES = [
  'account_closed', 'invalid_account', 'payee_restricted', 'insufficient_platform_balance', 'provider_outage', 'rate_limited',
  'compliance_review', 'currency_unsupported', 'other',
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];
export type FailureClass = 'retryable' | 'definitive' | 'practitioner_action';

export const EXCEPTION_TYPES = [
  'time_edit_over_threshold', 'amount_over_median_multiple', 'work_log_mismatch', 'rate_below_lock', 'method_not_ready',
  'tax_profile_missing', 'below_minimum', 'hold_sla_at_risk', 'funding_shortfall', 'reconciliation_blocking', 'fx_missing',
] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

/** PAY-I12: the blocking run exceptions; the rest are warnings that exclude the item while its lines wait. */
export const BLOCKING_EXCEPTIONS: ReadonlySet<ExceptionType> = new Set<ExceptionType>([
  'work_log_mismatch', 'rate_below_lock', 'time_edit_over_threshold', 'amount_over_median_multiple', 'hold_sla_at_risk',
  'funding_shortfall', 'reconciliation_blocking', 'fx_missing',
]);

export const EXCLUSION_REASONS = ['no_ready_method', 'method_change_hold', 'below_minimum', 'tax_profile_missing', 'exception_unresolved', 'payee_closed'] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

export const HOLD_BASIS_TYPES = ['account_review', 'ts_case', 'pay_dispute', 'review'] as const;
export type HoldBasisType = (typeof HOLD_BASIS_TYPES)[number];

export const DISPUTE_CATEGORIES = ['time_wrong', 'rate_wrong', 'work_missing', 'held_amount', 'other'] as const;
export type DisputeCategory = (typeof DISPUTE_CATEGORIES)[number];

export const DISPUTE_STATUSES = ['received', 'with_finance', 'needs_input', 'resolved', 'in_second_review', 'escalated', 'withdrawn'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const LATE_CAUSES = ['our_processing', 'funding_shortfall', 'provider_outage', 'rail_delay', 'practitioner_details', 'fraud_hold_with_finding', 'released_hold'] as const;
export type LateCause = (typeof LATE_CAUSES)[number];

export const RECON_KINDS = ['provider_transactions', 'provider_balance', 'ledger_integrity', 'subledger_vs_lines', 'work_log_vs_lines', 'statement_rederivation'] as const;
export type ReconKind = (typeof RECON_KINDS)[number];

export const RECON_EXCEPTION_TYPES = [
  'unmatched_provider_line', 'unmatched_attempt', 'amount_mismatch', 'currency_mismatch', 'status_mismatch', 'balance_mismatch',
  'unbooked_fee', 'duplicate_payout_suspected', 'ledger_unbalanced', 'projection_drift', 'subledger_mismatch',
  'work_log_missing_accrual', 'statement_hash_mismatch',
] as const;
export type ReconExceptionType = (typeof RECON_EXCEPTION_TYPES)[number];

/** 17 §2.2.8: these reconciliation exceptions are blocking (PAY-I12). */
export const BLOCKING_RECON_EXCEPTIONS: ReadonlySet<ReconExceptionType> = new Set<ReconExceptionType>([
  'duplicate_payout_suspected', 'balance_mismatch', 'ledger_unbalanced', 'projection_drift', 'subledger_mismatch', 'statement_hash_mismatch',
]);

/** Credit line types that the statement counts as "credits" rather than gross (17 §2.2.6). */
export const CREDIT_LINE_TYPES: ReadonlySet<LineType> = new Set<LineType>(['late_credit', 'adjustment_credit']);

/** Lines payable in a run (17 §4.3 item 2). */
export const PAYABLE_STATUSES: ReadonlySet<LineStatus> = new Set<LineStatus>(['accepted', 'released', 'carried_forward']);
