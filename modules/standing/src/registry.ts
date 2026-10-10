/**
 * Standing's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/standing` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { RecordChainAnchorResults } from './commands/record-chain-anchor-results';
import { RecordOtsUpgrade } from './commands/record-ots-upgrade';
import { RequestChainAnchors } from './commands/request-chain-anchors';
import { SealChainDay } from './commands/seal-chain-day';
import { VerifyChain } from './commands/verify-chain';
import { runChainAnchoring } from './flows/chain-anchoring';
import { AcceptFinding } from './commands/accept-finding';
import { AddAppealInformation } from './commands/add-appeal-information';
import { AgreeAppealExtension } from './commands/agree-appeal-extension';
import { ApplyUpstreamEvent } from './commands/apply-upstream-event';
import { AssignAppealReviewer } from './commands/assign-appeal-reviewer';
import { CaptureSystemRecordEvidence } from './commands/capture-system-record-evidence';
import { CloseInformationRequest } from './commands/close-information-request';
import { ComputeConflictExclusions } from './commands/compute-conflict-exclusions';
import { EscalateAppeal } from './commands/escalate-appeals';
import { ExpireAppealDrafts } from './commands/expire-appeal-drafts';
import { ExtendAppealDeadline } from './commands/extend-appeal-deadline';
import { OpenDefaultReview } from './commands/open-default-review';
import { PublishAppealDecision } from './commands/publish-appeal-decision';
import { DraftReasonCodeVersion, PublishReasonCodeVersion } from './commands/reason-code-versions';
import { ReassignAppealReviewer } from './commands/reassign-appeal-reviewer';
import { RecomputeStandingStatus } from './commands/recompute-standing-status';
import { RecordOutcomeFeedback } from './commands/record-outcome-feedback';
import { RecordPractitionerResponse } from './commands/record-practitioner-response';
import { MarkRemedyNotApplicable, RetryRemedy } from './commands/remedies';
import { RemindResponseWindow } from './commands/remind-response-window';
import { RequestPractitionerInformation } from './commands/request-practitioner-information';
import { RestrictionReviewDue } from './commands/restriction-review-due';
import { SaveAppealDecisionDraft } from './commands/save-appeal-decision-draft';
import { SaveAppealDraft } from './commands/save-appeal-draft';
import { SubmitAppeal } from './commands/submit-appeal';
import { SubmitFurtherReview } from './commands/submit-further-review';
import { WatchRemedies } from './commands/watch-remedies';
import { WithdrawAccountReview } from './commands/withdraw-account-review';
import { WithdrawAppeal } from './commands/withdraw-appeal';
import { getAccountReview } from './queries/get-account-review';
import { getActiveRestrictions, listActiveRestrictions } from './queries/get-active-restrictions';
import { getAppealCase } from './queries/get-appeal-case';
import { getAppealDraft } from './queries/get-appeal-draft';
import { getAppealOutcome } from './queries/get-appeal-outcome';
import { getAppealsQueue } from './queries/get-appeals-queue';
import { getReviewableDecision } from './queries/get-reviewable-decision';
import { getStandingCentre } from './queries/get-standing-centre';
import { getStandingStatus } from './queries/get-standing-status';
import { exportPractitionerData, getConflictExclusions, getEvidenceItem, getEvidenceVisibility } from './queries/evidence-and-exclusions';
import { getConflictRules } from './queries/get-conflict-rules';
import { getDecisionRecord } from './queries/get-decision-record';
import { getDecisionTrail } from './queries/get-decision-trail';
import { listPendingOtsUpgrades } from './queries/list-pending-ots-upgrades';
import { listReasonCodes } from './queries/list-reason-codes';
import { listRecentDecisions } from './queries/list-recent-decisions';
import { verifyChainDay } from './queries/verify-chain-day';

export const commands: readonly AnyCommandDefinition[] = [
  SealChainDay,
  RequestChainAnchors,
  RecordChainAnchorResults,
  RecordOtsUpgrade,
  VerifyChain,
  SaveAppealDraft, SubmitAppeal, SubmitFurtherReview, AcceptFinding, AddAppealInformation, RecordPractitionerResponse, WithdrawAppeal,
  RequestPractitionerInformation, OpenDefaultReview, AssignAppealReviewer, ReassignAppealReviewer, EscalateAppeal, ExtendAppealDeadline,
  AgreeAppealExtension, SaveAppealDecisionDraft, PublishAppealDecision, WithdrawAccountReview, CloseInformationRequest, RetryRemedy,
  MarkRemedyNotApplicable, RecordOutcomeFeedback, ComputeConflictExclusions, RecomputeStandingStatus, DraftReasonCodeVersion,
  PublishReasonCodeVersion, RemindResponseWindow, WatchRemedies, RestrictionReviewDue, ExpireAppealDrafts, CaptureSystemRecordEvidence,
  ApplyUpstreamEvent,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  listReasonCodes,
  getDecisionRecord,
  getDecisionTrail,
  listRecentDecisions,
  verifyChainDay,
  getConflictRules,
  listPendingOtsUpgrades,
  getStandingStatus, getActiveRestrictions, listActiveRestrictions, getStandingCentre, getAccountReview, getReviewableDecision, getAppealDraft,
  getAppealOutcome, getAppealsQueue, getAppealCase, getEvidenceItem, getConflictExclusions, getEvidenceVisibility, exportPractitionerData,
] as unknown as readonly QueryDefinition[];

export { subscribers, consumerCommands } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';

/** Jobs of kind `workflow`: the flow the jobs Worker runs (each step its own transaction). */
export const workflows = { 'standing.anchor_chain_day': runChainAnchoring } as const;

export { RecordChainAnchorResults, RecordOtsUpgrade, RequestChainAnchors, SealChainDay, VerifyChain, runChainAnchoring };
export {
  SaveAppealDraft, SubmitAppeal, SubmitFurtherReview, AcceptFinding, AddAppealInformation, RecordPractitionerResponse, WithdrawAppeal,
  RequestPractitionerInformation, OpenDefaultReview, AssignAppealReviewer, ReassignAppealReviewer, EscalateAppeal, ExtendAppealDeadline,
  AgreeAppealExtension, SaveAppealDecisionDraft, PublishAppealDecision, WithdrawAccountReview, CloseInformationRequest, RetryRemedy,
  MarkRemedyNotApplicable, RecordOutcomeFeedback, ComputeConflictExclusions, RecomputeStandingStatus, DraftReasonCodeVersion,
  PublishReasonCodeVersion, RemindResponseWindow, WatchRemedies, RestrictionReviewDue, ExpireAppealDrafts, CaptureSystemRecordEvidence, ApplyUpstreamEvent,
};
export { createCaseKernel, openAccountReviewInputSchema, imposeRestrictionInputSchema, liftRestrictionInputSchema, type CaseKernel, type OpenAccountReviewInput, type ImposeRestrictionInput, type LiftRestrictionInput } from './infra/case-kernel';
export { appealDraftV1, type AppealDraftV1 } from './domain/appeals';
export type { StandingRuntime } from './flows/runtime';
export type { AnchorOutcome, TimestampAnchorPort } from './domain/ports';
export { FreeTsaAnchor, OpenTimestampsAnchor, webSha256 } from './infra/anchor-providers';
export { ListPendingOtsUpgrades } from './queries/descriptors';

export { createDecisionRecorder, unwiredDecisionRecorder, type DecisionRecorderDeps, type StandingDecisionRecorder } from './infra/decision-recorder';
export { createEvidenceAttacher, type EvidenceAttacher } from './infra/evidence-attacher';
export { attachEvidenceInputSchema, type AttachEvidenceInput, type AttachedEvidence } from './domain/attach-evidence';
export type { RecordingCommand } from './domain/record-decision';
export { STANDING_ERRORS } from './domain/errors';
