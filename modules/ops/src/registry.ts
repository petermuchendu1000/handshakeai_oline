/**
 * Module 25's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/ops` (index.ts), which re-exports this file behind the guard. The composition root reads `commands`,
 * `queries`, `subscribers` and `jobs` from here.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { AddFinding, AssignCase, AttachSignalToCase, CloseCase, LinkCaseEvidence, OpenCase, RequestPractitionerAccount, UnlinkCaseEvidence, WaiveAccountRequest, WithdrawFinding } from './commands/cases';
import { ApproveRestriction, DraftProposal, ProposeRestriction, RejectProposal, WithdrawProposal } from './commands/proposals';
import { ApplyAppealDecided, ApplyAppealSubmitted, ApplyRestrictionLifted, CorrectExposure, EvaluatePayoutDestination, OpenCaseFromAuthenticityFinding, OpenWelfareFromProblemReport, RecomputeTwoPersonCommitments, RecordMetricComputed, RecordModuleSignal, SyncCaseStage, UpsertCommitmentClaim } from './commands/consumers';
import { ApproveFraudFinding, RecordFraudFinding, RejectFraudFinding, ReverseFraudFinding, WithdrawFraudFinding } from './commands/fraud';
import { ComputeRulePrecision, DrawWeeklyDecisionSample, EraseOnAccountDeletion, EvaluateBatchRules, ListEnforcementTests, NoPenaltyAudit, ProjectReportRateAlert, ReconcileExposure, RecordEnforcementTests, RunControlProbes, SignalTriageAgeing } from './commands/jobs';
import { ApplyProtectiveLock, RecordLockNotified, ReleaseProtectiveLock, ReviewProtectiveLock } from './commands/locks';
import { ApproveExposureCapOverride, OptIntoProtectedAssignments, ProposeExposureCapOverride, RecordExposure, StepAwayFromProtected, UpdateProtectedSettings } from './commands/protected';
import { ApplyClockEventToQueue, DecideModerationReport, DrawDecisionSample, RebuildQueueItems, RecordSampleReview } from './commands/queues';
import { AnnounceCommitment, ApproveCommitmentParameter, DefineCommitment, DefineEnforcementControl, DraftCommitmentVersion, RecomputeClaimability, RecordEnforcementTestResult, RejectCommitmentParameter, ReturnCommitmentVersion, RevokeClaimability, SetCommitmentOwner, SetCommitmentParameter, SignOffCommitment, SubmitCommitmentVersionForSignoff, WithdrawCommitmentAnnouncement, WithdrawCommitmentParameter, WithdrawSignOff } from './commands/register';
import { ActivateTsRule, DefineTsRule, DismissSignal, MergeSignal, RecordSignal, ReopenSignal, RetireTsRule, SetSignalInputClass } from './commands/signals';
import { AcknowledgeWelfareRequest, AttestCounsellingAttendance, CloseWelfareRequest, OpenWelfareRequest, RecordCounsellingReferral, RecordReferralDeclined } from './commands/welfare';
import { getCase, getProposalPreview, listSignalsAndCases } from './queries/cases';
import { getNextQueueItem, getOpsHome, listQueueItems } from './queries/home';
import { getCommitmentDetail, getCommitmentParameterQuery, getCommitmentRegister, getCommitmentStatus, getModerationLog, getSignalInputCatalogue, listSeparationOfDutiesRules } from './queries/register';
import { exportPractitionerData, getExposureAllowance, getProtectedSettings, getProtectiveLockStatus, getWelfareOverview } from './queries/welfare';

export const commands: readonly AnyCommandDefinition[] = [
  // Signals and rules
  DefineTsRule, ActivateTsRule, RetireTsRule, SetSignalInputClass, RecordSignal, DismissSignal, ReopenSignal, MergeSignal,
  // Cases
  OpenCase, AssignCase, AttachSignalToCase, LinkCaseEvidence, UnlinkCaseEvidence, AddFinding, WithdrawFinding, RequestPractitionerAccount, WaiveAccountRequest,
  DraftProposal, ProposeRestriction, WithdrawProposal, RejectProposal, ApproveRestriction, CloseCase,
  // Fraud findings
  RecordFraudFinding, ApproveFraudFinding, RejectFraudFinding, WithdrawFraudFinding, ReverseFraudFinding,
  // Protective locks
  ApplyProtectiveLock, ReviewProtectiveLock, ReleaseProtectiveLock, RecordLockNotified,
  // Protected Assignments and welfare
  OptIntoProtectedAssignments, UpdateProtectedSettings, StepAwayFromProtected, ProposeExposureCapOverride, ApproveExposureCapOverride, RecordExposure,
  OpenWelfareRequest, AcknowledgeWelfareRequest, RecordCounsellingReferral, AttestCounsellingAttendance, RecordReferralDeclined, CloseWelfareRequest,
  // Commitment Register
  DefineCommitment, SetCommitmentOwner, DraftCommitmentVersion, SubmitCommitmentVersionForSignoff, ReturnCommitmentVersion, DefineEnforcementControl,
  SetCommitmentParameter, ApproveCommitmentParameter, RejectCommitmentParameter, WithdrawCommitmentParameter, SignOffCommitment, WithdrawSignOff,
  AnnounceCommitment, WithdrawCommitmentAnnouncement, RevokeClaimability, RecomputeClaimability, RecordEnforcementTestResult,
  // Queues, QA-of-ops, moderation
  ApplyClockEventToQueue, RebuildQueueItems, DrawDecisionSample, RecordSampleReview, DecideModerationReport,
  // CI, probes, jobs and the eraser
  ListEnforcementTests, RecordEnforcementTests, RunControlProbes, EvaluateBatchRules, ReconcileExposure, ComputeRulePrecision, DrawWeeklyDecisionSample,
  NoPenaltyAudit, SignalTriageAgeing, ProjectReportRateAlert, EraseOnAccountDeletion,
  // Consumers
  RecordModuleSignal, EvaluatePayoutDestination, OpenCaseFromAuthenticityFinding, OpenWelfareFromProblemReport, CorrectExposure,
  ApplyAppealSubmitted, ApplyAppealDecided, ApplyRestrictionLifted, SyncCaseStage, UpsertCommitmentClaim, RecordMetricComputed, RecomputeTwoPersonCommitments,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getOpsHome, listQueueItems, getNextQueueItem, listSignalsAndCases, getCase, getProposalPreview,
  getProtectiveLockStatus, getProtectedSettings, getExposureAllowance, getWelfareOverview,
  getCommitmentRegister, getCommitmentDetail, getCommitmentStatus, getCommitmentParameterQuery, getSignalInputCatalogue, listSeparationOfDutiesRules, getModerationLog, exportPractitionerData,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';

// Command definitions the web app's Server Actions dispatch through `runCommand` (apps/web is the app, not another
// module — 25 §5.4; precedent: @pantheons/profile re-exports its desk commands for the vetting pages).
export { OptIntoProtectedAssignments, UpdateProtectedSettings, StepAwayFromProtected } from './commands/protected';
export { OpenWelfareRequest, AcknowledgeWelfareRequest, AttestCounsellingAttendance } from './commands/welfare';

// 25's two CI endpoints (25 §4.10, §7; 33 §7.2 "Reporting to A-27"; 35 R-090). They carry no schedule row — nothing
// dispatches them, `main.yml`'s `report` job calls them — so `jobs.ts` cannot declare them and the jobs route has
// to name the definitions. `apps/web/src/server/job-endpoints.ts` is the only caller.
export { ListEnforcementTests, RecordEnforcementTests } from './commands/jobs';
