/**
 * Pay's registrations without the `server-only` guard, so tests can load them. Production imports `@pantheons/pay`
 * (index.ts), which re-exports this behind the guard. The composition root appends `commands`, `queries`,
 * `subscribers` and `jobs` (17 §5, §7; 37 §9).
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { AcceptLongPendingLines } from './commands/accept-long-pending-lines';
import { AccrueFixedUnit } from './commands/accrue-fixed-unit';
import { AccrueLateCredits } from './commands/sweeps';
import { AccrueOutageCredit } from './commands/accrue-outage-credit';
import { AccrueReferralBonus } from './commands/accrue-referral-bonus';
import { AccrueUnitPay } from './commands/accrue-unit-pay';
import { AccrueWindDown } from './commands/accrue-wind-down';
import { AccrueWorkTime } from './commands/accrue-work-time';
import { AcknowledgePayDispute } from './commands/acknowledge-pay-dispute';
import { AddDisputeInformation } from './commands/add-dispute-information';
import { ApplyPayeeClosure } from './commands/apply-payee-closure';
import { ApplyPayeeStatus } from './commands/apply-payee-status';
import { ApplyPayoutResult } from './commands/apply-payout-result';
import { ApplySubmittedTimePolicy } from './commands/apply-submitted-time-policy';
import { ApplyTaxFormStatus } from './commands/apply-tax-form-status';
import { ApplyTimeCorrection } from './commands/apply-time-correction';
import { ApproveHold } from './commands/approve-hold';
import { ApprovePayRun } from './commands/approve-pay-run';
import { AssignReconciliationException } from './commands/resolve-reconciliation-exception';
import { ClassifyLateIncident } from './commands/classify-late-incident';
import { CloseAccountingPeriod } from './commands/close-accounting-period';
import { CloseCycle } from './commands/close-cycle';
import { CreateAdHocPayRun } from './commands/create-ad-hoc-pay-run';
import { CreateAdjustment } from './commands/create-adjustment';
import { CreateHold } from './commands/create-hold';
import { DecidePayDispute } from './commands/decide-pay-dispute';
import { DetectLatePay } from './commands/detect-late-pay';
import { DraftRateMethodVersion } from './commands/rate-methods';
import { EnforceHoldLimits } from './commands/enforce-hold-limits';
import { EnsurePayee } from './commands/ensure-payee';
import { EscalatePayDispute } from './commands/escalate-pay-dispute';
import { ExecutePayoutAttempt } from './commands/execute-payout-attempt';
import { ForfeitHeldLines } from './commands/forfeit-held-lines';
import { FreezeRecentPayoutMethods } from './commands/freeze-payout-methods';
import { IngestProviderReport } from './commands/ingest-provider-report';
import { ListDuePayoutAttempts, ListFxPairsToSnapshot, ListPayeesToSync, ListPayoutsToPoll, ListProviderAccountsToReconcile, ListUnknownPayouts } from './commands/provider-worklists';
import { IssueLateCompensation } from './commands/issue-late-compensation';
import { LinkOrProposeHold } from './commands/link-or-propose-hold';
import { MarkLinesAccepted } from './commands/mark-lines-accepted';
import { MarkPayRunReady } from './commands/mark-pay-run-ready';
import { MarkPayoutMethodsEligible } from './commands/mark-payout-methods-eligible';
import { MarkSnapshotStale } from './commands/mark-snapshot-stale';
import { OpenAccountingPeriod } from './commands/open-accounting-period';
import { OpenCycles } from './commands/open-cycles';
import { OpenPayDispute } from './commands/open-pay-dispute';
import { PreparePayRun } from './commands/prepare-pay-run';
import { PublishRateMethodVersion } from './commands/rate-methods';
import { ReconcileInternal } from './commands/reconcile-internal';
import { ReconcilePayRun } from './commands/reconcile-pay-run';
import { ReconcileProviderAccount } from './commands/reconcile-provider-account';
import { RecordFunding } from './commands/record-funding';
import { RecordHoldCondition } from './commands/record-hold-condition';
import { RecordTaxDocument } from './commands/record-tax-document';
import { RejectHold } from './commands/reject-hold';
import { ReleaseHold } from './commands/release-hold';
import { RemovePayoutMethod } from './commands/manage-payout-methods';
import { RenderStatementDocuments } from './commands/render-statement-documents';
import { RenewHold } from './commands/renew-hold';
import { RequestDisputeInformation } from './commands/request-dispute-information';
import { RequestDisputeSecondReview } from './commands/request-dispute-second-review';
import { RequestRateMethodChanges } from './commands/rate-methods';
import { ResolveReconciliationException } from './commands/resolve-reconciliation-exception';
import { ResolveRunException } from './commands/resolve-run-exception';
import { ResolveUnknownPayout } from './commands/resolve-unknown-payout';
import { RestoreForfeitedLines } from './commands/restore-forfeited-lines';
import { ResumePayoutMethods } from './commands/freeze-payout-methods';
import { RetryPayout } from './commands/retry-payout';
import { RevealPayoutDetail } from './commands/reveal-payout-detail';
import { ReverseJournalEntry } from './commands/reverse-journal-entry';
import { SendPayRun } from './commands/send-pay-run';
import { SetPayRail } from './commands/set-pay-rail';
import { SetPrimaryPayoutMethod } from './commands/manage-payout-methods';
import { SettlePayeeBalance } from './commands/settle-payee-balance';
import { SetupPayoutMethod } from './commands/setup-payout-method';
import { SnapshotFxRates } from './commands/snapshot-fx-rates';
import { SubmitRateMethodForApproval } from './commands/rate-methods';
import { SubmitTaxForm } from './commands/submit-tax-form';
import { SupersedePayLine } from './commands/supersede-pay-line';
import { TaxFormExpiryNotices } from './commands/sweeps';
import { WithdrawPayDispute } from './commands/withdraw-pay-dispute';
import { calculateWindDownQuery } from './queries/calculate-wind-down';
import { exportPractitionerDataQuery } from './queries/export-practitioner-data';
import { getBriefPayStatusQuery } from './queries/owed-queries';
import { getBriefRateQuoteQuery } from './queries/rate-queries';
import { getJournalQuery } from './queries/ledger-queries';
import { getLateCompensationLogQuery } from './queries/statement-queries';
import { getPayDisputeQuery } from './queries/dispute-queries';
import { getPayOverviewQuery } from './queries/overview-queries';
import { getPayOwedQuery } from './queries/owed-queries';
import { getPayRunQuery } from './queries/run-queries';
import { getPaySetupQuery } from './queries/setup-queries';
import { getPayTileQuery } from './queries/overview-queries';
import { getPayeeReadinessQuery } from './queries/setup-queries';
import { getPractitionerPayLedgerQuery } from './queries/ledger-queries';
import { getPublicPaySheetQuery } from './queries/overview-queries';
import { getRateCardQuery } from './queries/rate-queries';
import { getRateTablesQuery } from './queries/ops-dispute-rate-queries';
import { getReconciliationStatusQuery } from './queries/ledger-queries';
import { getReferenceFxRateQuery } from './queries/rate-queries';
import { getStatementQuery } from './queries/statement-queries';
import { getWorkLogPayAnnotationsQuery } from './queries/owed-queries';
import { listAnnualTaxDocumentsQuery } from './queries/statement-queries';
import { listBillableCostQuery } from './queries/owed-queries';
import { listDisputesAndHoldsQuery } from './queries/ops-dispute-rate-queries';
import { listPayDisputesQuery } from './queries/dispute-queries';
import { listPayRunsQuery } from './queries/run-queries';
import { listPayeesOnRailQuery } from './queries/setup-queries';
import { listRailsForCountryQuery } from './queries/setup-queries';
import { listStatementsQuery } from './queries/statement-queries';

export const commands: readonly AnyCommandDefinition[] = [
  AcceptLongPendingLines,
  AccrueFixedUnit,
  AccrueLateCredits,
  AccrueOutageCredit,
  AccrueReferralBonus,
  AccrueUnitPay,
  AccrueWindDown,
  AccrueWorkTime,
  AcknowledgePayDispute,
  AddDisputeInformation,
  ApplyPayeeClosure,
  ApplyPayeeStatus,
  ApplyPayoutResult,
  ApplySubmittedTimePolicy,
  ApplyTaxFormStatus,
  ApplyTimeCorrection,
  ApproveHold,
  ApprovePayRun,
  AssignReconciliationException,
  ClassifyLateIncident,
  CloseAccountingPeriod,
  CloseCycle,
  CreateAdHocPayRun,
  CreateAdjustment,
  CreateHold,
  DecidePayDispute,
  DetectLatePay,
  DraftRateMethodVersion,
  EnforceHoldLimits,
  EnsurePayee,
  EscalatePayDispute,
  ExecutePayoutAttempt,
  ForfeitHeldLines,
  FreezeRecentPayoutMethods,
  IngestProviderReport,
  IssueLateCompensation,
  LinkOrProposeHold,
  ListDuePayoutAttempts,
  ListFxPairsToSnapshot,
  ListPayeesToSync,
  ListPayoutsToPoll,
  ListProviderAccountsToReconcile,
  ListUnknownPayouts,
  MarkLinesAccepted,
  MarkPayRunReady,
  MarkPayoutMethodsEligible,
  MarkSnapshotStale,
  OpenAccountingPeriod,
  OpenCycles,
  OpenPayDispute,
  PreparePayRun,
  PublishRateMethodVersion,
  ReconcileInternal,
  ReconcilePayRun,
  ReconcileProviderAccount,
  RecordFunding,
  RecordHoldCondition,
  RecordTaxDocument,
  RejectHold,
  ReleaseHold,
  RemovePayoutMethod,
  RenderStatementDocuments,
  RenewHold,
  RequestDisputeInformation,
  RequestDisputeSecondReview,
  RequestRateMethodChanges,
  ResolveReconciliationException,
  ResolveRunException,
  ResolveUnknownPayout,
  RestoreForfeitedLines,
  ResumePayoutMethods,
  RetryPayout,
  RevealPayoutDetail,
  ReverseJournalEntry,
  SendPayRun,
  SetPayRail,
  SetPrimaryPayoutMethod,
  SettlePayeeBalance,
  SetupPayoutMethod,
  SnapshotFxRates,
  SubmitRateMethodForApproval,
  SubmitTaxForm,
  SupersedePayLine,
  TaxFormExpiryNotices,
  WithdrawPayDispute,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  calculateWindDownQuery,
  exportPractitionerDataQuery,
  getBriefPayStatusQuery,
  getBriefRateQuoteQuery,
  getJournalQuery,
  getLateCompensationLogQuery,
  getPayDisputeQuery,
  getPayOverviewQuery,
  getPayOwedQuery,
  getPayRunQuery,
  getPaySetupQuery,
  getPayTileQuery,
  getPayeeReadinessQuery,
  getPractitionerPayLedgerQuery,
  getPublicPaySheetQuery,
  getRateCardQuery,
  getRateTablesQuery,
  getReconciliationStatusQuery,
  getReferenceFxRateQuery,
  getStatementQuery,
  getWorkLogPayAnnotationsQuery,
  listAnnualTaxDocumentsQuery,
  listBillableCostQuery,
  listDisputesAndHoldsQuery,
  listPayDisputesQuery,
  listPayRunsQuery,
  listPayeesOnRailQuery,
  listRailsForCountryQuery,
  listStatementsQuery,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, providerJobs } from './jobs';
export { flags } from './flags';
