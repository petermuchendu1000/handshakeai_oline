/**
 * Pay's scheduled jobs (17 §7, ADR-0020): each a `platform.schedules` row dispatched by 26's one cron to
 * `/api/jobs/<job>`, running its command as `systemActor(<job>)`. Event-triggered work (statement rendering on
 * `pay.statement.published`, final-pay on `pay.payout.succeeded`, journal export on `CloseAccountingPeriod`) is
 * driven by the PayRunWorkflow and the flows, not a cron, and is therefore not declared here (reported).
 * `close_cycle`, `detect_late_pay`, `prepare_deadline_check`, `resolve_unknown_payouts` and `enforce_hold_limits`
 * are commitment-critical (heartbeats).
 *
 * Six jobs call a provider (Stripe, Wise, the ECB). They are `kind: 'workflow'` and their bodies are the flows in
 * `providerJobs`, so the route runs them **outside** any transaction: an HTTP round trip inside an open transaction
 * holds locks and connections for the whole provider timeout (00 §10, 26 §4.6). Their `command` is the work-list
 * command the flow starts with, so the single-command path stays harmless if the route has not picked the map up.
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
import { ListDuePayoutAttempts, ListFxPairsToSnapshot, ListPayeesToSync, ListPayoutsToPoll, ListProviderAccountsToReconcile, ListUnknownPayouts } from './commands/provider-worklists';
import { AccrueLateCredits, FundCheck, PeriodCloseReminder, PrepareDeadlineCheck, RebuildProjections, ReleaseDueHolds, SettlePayeeBalances, TaxFormExpiryNotices } from './commands/sweeps';

const base = { kind: 'short' as const, maxRuntimeSeconds: 120, environmentScope: 'all' as const };
/** A provider-calling job: the whole flow runs outside a transaction, so it is allowed the provider's own timeouts. */
const provider = { kind: 'workflow' as const, maxRuntimeSeconds: 600, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...base, jobName: 'pay.open_cycles', cron: '10 0 * * *', isCommitmentCritical: false, command: OpenCycles, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.close_cycle', cron: '*/5 * * * *', isCommitmentCritical: true, command: CloseCycle, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.accept_long_pending', cron: '30 1 * * *', isCommitmentCritical: false, command: AcceptLongPendingLines, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.prepare_deadline_check', cron: '0 * * * *', isCommitmentCritical: true, command: PrepareDeadlineCheck, input: () => ({}) }),
  defineJob({ ...provider, jobName: 'pay.execute_due_attempts', cron: '*/5 * * * *', isCommitmentCritical: false, command: ListDuePayoutAttempts, input: () => ({}) }),
  defineJob({ ...provider, jobName: 'pay.resolve_unknown_payouts', cron: '*/10 * * * *', isCommitmentCritical: true, command: ListUnknownPayouts, input: () => ({}) }),
  defineJob({ ...provider, jobName: 'pay.poll_payouts', cron: '*/15 * * * *', isCommitmentCritical: false, command: ListPayoutsToPoll, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.detect_late_pay', cron: '5 * * * *', isCommitmentCritical: true, command: DetectLatePay, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.accrue_late_credit_daily', cron: '20 0 * * *', isCommitmentCritical: false, command: AccrueLateCredits, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.enforce_hold_limits', cron: '*/15 * * * *', isCommitmentCritical: true, command: EnforceHoldLimits, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.release_due_holds', cron: '0 * * * *', isCommitmentCritical: false, command: ReleaseDueHolds, input: () => ({}) }),
  defineJob({ ...base, jobName: 'pay.mark_payout_methods_eligible', cron: '*/15 * * * *', isCommitmentCritical: false, command: MarkPayoutMethodsEligible, input: () => ({}) }),
  defineJob({ ...provider, jobName: 'pay.sync_payee_status', cron: '0 5 * * *', isCommitmentCritical: false, command: ListPayeesToSync, input: () => ({}) }),
  defineJob({ ...provider, jobName: 'pay.reconcile_provider_accounts', cron: '20 3 * * *', isCommitmentCritical: false, command: ListProviderAccountsToReconcile, input: () => ({}) }),
  defineJob({ ...provider, jobName: 'pay.snapshot_fx_rates', cron: '30 16 * * 1-5', isCommitmentCritical: false, command: ListFxPairsToSnapshot, input: () => ({}) }),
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

/**
 * The flow behind each provider-calling job, keyed by job name, as 11 and 13 export it. The jobs route builds its
 * `workflowRunners` from these maps; see the composition note in the module's report for the one line it needs.
 */
export { providerJobs } from './flows/job-flows';
