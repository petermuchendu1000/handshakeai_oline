/**
 * Pay's scheduled jobs (17 §7, ADR-0020): each a `platform.schedules` row dispatched by 26's one cron to
 * `/api/jobs/<job>`, running its command as `systemActor(<job>)`. Event-triggered work (statement rendering on
 * `pay.statement.published`, final-pay on `pay.payout.succeeded`, journal export on `CloseAccountingPeriod`, and the
 * per-provider `ingest_provider_reports` / `snapshot_fx_rates` which need provider input) is driven by the
 * PayRunWorkflow and flows, not a cron, and is therefore not declared here (reported). `close_cycle`, `detect_late_pay`,
 * `prepare_deadline_check`, `resolve_unknown_payouts` and `enforce_hold_limits` are commitment-critical (heartbeats).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { AcceptLongPendingLines } from './commands/accept-long-pending-lines';
import { CloseCycle } from './commands/close-cycle';
import { DetectLatePay } from './commands/detect-late-pay';
import { EnforceHoldLimits } from './commands/enforce-hold-limits';
import { MarkPayoutMethodsEligible } from './commands/mark-payout-methods-eligible';
import { OpenAccountingPeriod } from './commands/open-accounting-period';
import { OpenCycles } from './commands/open-cycles';
import { ReconcileInternal } from './commands/reconcile-internal';
import { AccrueLateCredits, ExecuteDueAttempts, FundCheck, PeriodCloseReminder, PollPayouts, PrepareDeadlineCheck, RebuildProjections, ReleaseDueHolds, ResolveUnknownPayouts, SettlePayeeBalances, SyncPayeeStatus, TaxFormExpiryNotices } from './commands/sweeps';

const base = { kind: 'short' as const, maxRuntimeSeconds: 120, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...base, jobName: 'pay.open_cycles', cron: '10 0 * * *', isCommitmentCritical: false, command: OpenCycles, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.close_cycle', cron: '*/5 * * * *', isCommitmentCritical: true, command: CloseCycle, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.accept_long_pending', cron: '30 1 * * *', isCommitmentCritical: false, command: AcceptLongPendingLines, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.prepare_deadline_check', cron: '0 * * * *', isCommitmentCritical: true, command: PrepareDeadlineCheck, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.execute_due_attempts', cron: '*/5 * * * *', isCommitmentCritical: false, command: ExecuteDueAttempts, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.resolve_unknown_payouts', cron: '*/10 * * * *', isCommitmentCritical: true, command: ResolveUnknownPayouts, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.poll_payouts', cron: '*/15 * * * *', isCommitmentCritical: false, command: PollPayouts, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.detect_late_pay', cron: '5 * * * *', isCommitmentCritical: true, command: DetectLatePay, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.accrue_late_credit_daily', cron: '20 0 * * *', isCommitmentCritical: false, command: AccrueLateCredits, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.enforce_hold_limits', cron: '*/15 * * * *', isCommitmentCritical: true, command: EnforceHoldLimits, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.release_due_holds', cron: '0 * * * *', isCommitmentCritical: false, command: ReleaseDueHolds, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.mark_payout_methods_eligible', cron: '*/15 * * * *', isCommitmentCritical: false, command: MarkPayoutMethodsEligible, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.sync_payee_status', cron: '0 5 * * *', isCommitmentCritical: false, command: SyncPayeeStatus, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.tax_form_expiry_notices', cron: '0 6 * * *', isCommitmentCritical: false, command: TaxFormExpiryNotices, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.fund_check', cron: '0 12 * * *', isCommitmentCritical: false, command: FundCheck, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.reconcile_ledger_integrity', cron: '30 2 * * *', isCommitmentCritical: true, command: ReconcileInternal, input: () => ({ kind: 'ledger_integrity' as const }) }),
  defineJob({ ...base, jobName: 'pay.reconcile_subledger', cron: '40 2 * * *', isCommitmentCritical: false, command: ReconcileInternal, input: () => ({ kind: 'subledger_vs_lines' as const }) }),
  defineJob({ ...base, jobName: 'pay.reconcile_work_log', cron: '50 2 * * *', isCommitmentCritical: false, command: ReconcileInternal, input: () => ({ kind: 'work_log_vs_lines' as const }) }),
  defineJob({ ...base, jobName: 'pay.rederive_statements', cron: '0 4 * * *', isCommitmentCritical: true, command: ReconcileInternal, input: () => ({ kind: 'statement_rederivation' as const }) }),
  defineJob({ ...base, jobName: 'pay.rebuild_projections', cron: '0 3 * * 0', isCommitmentCritical: false, command: RebuildProjections, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.settle_payee_balances', cron: '30 5 * * *', isCommitmentCritical: false, command: SettlePayeeBalances, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.open_accounting_period', cron: '5 0 1 * *', isCommitmentCritical: false, command: OpenAccountingPeriod, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.period_close_reminder', cron: '0 9 3 * *', isCommitmentCritical: false, command: PeriodCloseReminder, input: () => ({}) }),
];
