/**
 * Staffing's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/staffing` (index.ts), which re-exports this file behind the guard. `GetWaitlistContact` is built by the
 * composition root with the token port (`makeGetWaitlistContact`).
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { AcceptOffer } from './commands/accept-offer';
import { AcknowledgeEndingNotice } from './commands/acknowledge-ending-notice';
import { AdmitToPanel } from './commands/admit-to-panel';
import { AdvanceReferral } from './commands/advance-referral';
import { AgreeToWithdrawEndingNotice } from './commands/agree-to-withdraw-ending-notice';
import { AmendEndingNotice } from './commands/amend-ending-notice';
import { ApplyEngagementRateRaise } from './commands/apply-engagement-rate-raise';
import { ApproveEndingNotices } from './commands/approve-ending-notices';
import { AttributeReferral } from './commands/attribute-referral';
import { CancelEndingNotices } from './commands/cancel-ending-notices';
import { BeginEndingNoticeBatch, BlockEndingNotice, SettleEndingNoticeBatch } from './commands/ending-notice-pass';
import { CloseEngagementStaffing } from './commands/close-engagement-staffing';
import { CloseForecastWeeks } from './commands/close-forecast-weeks';
import { CompleteOnboardingStep } from './commands/complete-onboarding-step';
import { ComposeOffer } from './commands/compose-offer';
import { ComputeDemandForecasts } from './commands/compute-demand-forecasts';
import { ComputeMatches } from './commands/compute-matches';
import { ComputeOfferParity } from './commands/compute-offer-parity';
import { ComputeOverrideRates } from './commands/compute-override-rates';
import { ComputeScheduledMatches } from './commands/compute-scheduled-matches';
import { ConfirmPanelSpec } from './commands/confirm-panel-spec';
import { ConfirmWaitlistSubscription } from './commands/confirm-waitlist-subscription';
import { CountersignDocument } from './commands/countersign-document';
import { CreatePanel } from './commands/create-panel';
import { CreateReferralLink } from './commands/create-referral-link';
import { DeclineOffer } from './commands/decline-offer';
import { DeleteCandidateFeatures } from './commands/delete-candidate-features';
import { DiscardPanelSpecDraft } from './commands/discard-panel-spec-draft';
import { DisqualifyReferral } from './commands/disqualify-referral';
import { DraftMatchingPolicy } from './commands/draft-matching-policy';
import { DraftPanelSpec } from './commands/draft-panel-spec';
import { DrainWaitlistNotifications } from './commands/drain-waitlist-notifications';
import { EndPlacement } from './commands/end-placement';
import { EndPlacements } from './commands/end-placements';
import { ExpireOffer } from './commands/expire-offer';
import { ExpireOffers } from './commands/expire-offers';
import { ExpireReferralAttributions } from './commands/expire-referral-attributions';
import { ExtendPlacement } from './commands/extend-placement';
import { ExtendSigningDeadline } from './commands/extend-signing-deadline';
import { IssueEndingNotice } from './commands/issue-ending-notice';
import { IssueEndingNotices } from './commands/issue-ending-notices';
import { IssuePlannedEndNotices } from './commands/issue-planned-end-notices';
import { LeavePanel } from './commands/leave-panel';
import { LinkWaitlistSubscriptions } from './commands/link-waitlist-subscriptions';
import { MarkPlacementReady } from './commands/mark-placement-ready';
import { MarkReadyOnStartDate } from './commands/mark-ready-on-start-date';
import { NotifyWaitlist } from './commands/notify-waitlist';
import { PostponePlacementStart } from './commands/postpone-placement-start';
import { PrepareEndingNotices } from './commands/prepare-ending-notices';
import { PromoteFromWaitlist } from './commands/promote-from-waitlist';
import { PublishExpectedWait } from './commands/publish-expected-wait';
import { PublishExpectedWaits } from './commands/publish-expected-waits';
import { PublishMatchingPolicy } from './commands/publish-matching-policy';
import { PurgeUnconfirmedWaitlist } from './commands/purge-unconfirmed-waitlist';
import { QualifyReferral } from './commands/qualify-referral';
import { RaisePlacementRate } from './commands/raise-placement-rate';
import { RebuildCandidateFeatures } from './commands/rebuild-candidate-features';
import { RecordBackgroundCheck } from './commands/record-background-check';
import { ReducePlacementHours } from './commands/reduce-placement-hours';
import { RefreshCandidateFeatures } from './commands/refresh-candidate-features';
import { RejectEndingNotices } from './commands/reject-ending-notices';
import { RemindUnacknowledgedNotices } from './commands/remind-unacknowledged-notices';
import { ReorderWaitlist } from './commands/reorder-waitlist';
import { RequestPanelSpecChange } from './commands/request-panel-spec-change';
import { RequestPlacementEnd } from './commands/request-placement-end';
import { RetryBlockedNotices } from './commands/retry-blocked-notices';
import { ReviseOffer } from './commands/revise-offer';
import { RevokeReferralLink } from './commands/revoke-referral-link';
import { RunEndingNoticeBatches } from './commands/run-ending-notice-batches';
import { SavePanelSpecDraft } from './commands/save-panel-spec-draft';
import { SendOffers } from './commands/send-offers';
import { SendReferralInvite } from './commands/send-referral-invite';
import { SetPanelIntake } from './commands/set-panel-intake';
import { SetReferralTargetStatus } from './commands/set-referral-targets';
import { SignEngagementDocuments } from './commands/sign-engagement-documents';
import { StartPlacement } from './commands/start-placement';
import { SubscribeToWaitlist } from './commands/subscribe-to-waitlist';
import { SuppressWaitlistSubscription } from './commands/suppress-waitlist-subscription';
import { UnsubscribeFromWaitlist } from './commands/unsubscribe-from-waitlist';
import { WaitlistForPanel } from './commands/waitlist-for-panel';
import { WithdrawEndingNotice } from './commands/withdraw-ending-notice';
import { WithdrawOffer } from './commands/withdraw-offer';
import { countDirectoryViews } from './queries/count-directory-views';
import { exportPractitionerData } from './queries/export-practitioner-data';
import { getCapacityPlanner } from './queries/get-capacity-planner';
import { getDirectory } from './queries/get-directory';
import { getEndingNotice } from './queries/get-ending-notice';
import { getEngagementStaffingCounts } from './queries/get-engagement-staffing-counts';
import { getInvite } from './queries/get-invite';
import { getMatchExplanation } from './queries/get-match-explanation';
import { getOffer } from './queries/get-offer';
import { getOnboarding } from './queries/get-onboarding';
import { getPanelBuilder } from './queries/get-panel-builder';
import { getPanelCapacity } from './queries/get-panel-capacity';
import { getPanelFacts } from './queries/get-panel-facts';
import { getPanelField } from './queries/get-panel-field';
import { getPanelOutlook } from './queries/get-panel-outlook';
import { getPanelStatus } from './queries/get-panel-status';
import { getPlacementSummary } from './queries/get-placement-summary';
import { getPlacementTerms } from './queries/get-placement-terms';
import { getPractitionerHome } from './queries/get-practitioner-home';
import { getReferrals } from './queries/get-referrals';
import { getSigningDocuments } from './queries/get-signing-documents';
import { getStaffing } from './queries/get-staffing';
import { getWindDownPlan } from './queries/get-wind-down-plan';
import { listEndingNoticeWork } from './queries/list-ending-notice-work';
import { runIssueEndingNotices } from './flows/ending-notices';
import { listActivePlacements } from './queries/list-active-placements';
import { listLivePlacements } from './queries/list-active-placements';
import { listBoardForPractitioner } from './queries/list-board-for-practitioner';
import { listOwnEngagements } from './queries/list-own-engagements';
import { listReferralLinks } from './queries/list-referral-links';
import { replayMatchRun } from './queries/replay-match-run';

export const commands: readonly AnyCommandDefinition[] = [
  AcceptOffer,
  AcknowledgeEndingNotice,
  AdmitToPanel,
  AdvanceReferral,
  AgreeToWithdrawEndingNotice,
  AmendEndingNotice,
  ApplyEngagementRateRaise,
  ApproveEndingNotices,
  AttributeReferral,
  BeginEndingNoticeBatch,
  BlockEndingNotice,
  CancelEndingNotices,
  CloseEngagementStaffing,
  CloseForecastWeeks,
  CompleteOnboardingStep,
  ComposeOffer,
  ComputeDemandForecasts,
  ComputeMatches,
  ComputeOfferParity,
  ComputeOverrideRates,
  ComputeScheduledMatches,
  ConfirmPanelSpec,
  ConfirmWaitlistSubscription,
  CountersignDocument,
  CreatePanel,
  CreateReferralLink,
  DeclineOffer,
  DeleteCandidateFeatures,
  DiscardPanelSpecDraft,
  DisqualifyReferral,
  DraftMatchingPolicy,
  DraftPanelSpec,
  DrainWaitlistNotifications,
  EndPlacement,
  EndPlacements,
  ExpireOffer,
  ExpireOffers,
  ExpireReferralAttributions,
  ExtendPlacement,
  ExtendSigningDeadline,
  IssueEndingNotice,
  IssueEndingNotices,
  IssuePlannedEndNotices,
  LeavePanel,
  LinkWaitlistSubscriptions,
  MarkPlacementReady,
  MarkReadyOnStartDate,
  NotifyWaitlist,
  PostponePlacementStart,
  PrepareEndingNotices,
  PromoteFromWaitlist,
  PublishExpectedWait,
  PublishExpectedWaits,
  PublishMatchingPolicy,
  PurgeUnconfirmedWaitlist,
  QualifyReferral,
  RaisePlacementRate,
  RebuildCandidateFeatures,
  RecordBackgroundCheck,
  ReducePlacementHours,
  RefreshCandidateFeatures,
  RejectEndingNotices,
  RemindUnacknowledgedNotices,
  ReorderWaitlist,
  RequestPanelSpecChange,
  RequestPlacementEnd,
  RetryBlockedNotices,
  ReviseOffer,
  RevokeReferralLink,
  RunEndingNoticeBatches,
  SavePanelSpecDraft,
  SendOffers,
  SendReferralInvite,
  SetPanelIntake,
  SetReferralTargetStatus,
  SettleEndingNoticeBatch,
  SignEngagementDocuments,
  StartPlacement,
  SubscribeToWaitlist,
  SuppressWaitlistSubscription,
  UnsubscribeFromWaitlist,
  WaitlistForPanel,
  WithdrawEndingNotice,
  WithdrawOffer,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  countDirectoryViews,
  exportPractitionerData,
  getCapacityPlanner,
  getDirectory,
  getEndingNotice,
  getEngagementStaffingCounts,
  getInvite,
  getMatchExplanation,
  getOffer,
  getOnboarding,
  getPanelBuilder,
  getPanelCapacity,
  getPanelFacts,
  getPanelField,
  getPanelOutlook,
  getPanelStatus,
  getPlacementSummary,
  getPlacementTerms,
  getPractitionerHome,
  getReferrals,
  getSigningDocuments,
  getStaffing,
  getWindDownPlan,
  listEndingNoticeWork,
  listActivePlacements,
  listLivePlacements,
  listBoardForPractitioner,
  listOwnEngagements,
  listReferralLinks,
  replayMatchRun,
] as unknown as readonly QueryDefinition[];

export { makeGetWaitlistContact } from './queries/get-waitlist-contact';
export { subscribers } from './subscribers';
export { jobs } from './jobs';

/**
 * Jobs of kind `workflow`: the flow the jobs door runs, each of whose steps opens its own transaction (00 §10).
 * `staffing.issue_ending_notices` is declared `kind: 'workflow'` in `jobs.ts`, and until this map existed the door
 * refused it as `workflow_flow_missing` — so no ending notice was ever delivered, and C2's notice period could not
 * be kept (`docs/runbooks/RB-FT3-ending-notice.md`).
 */
export const workflows = { 'staffing.issue_ending_notices': runIssueEndingNotices } as const;

export { runIssueEndingNotices };
export { ListEndingNoticeWork } from './queries/descriptors';
export type { EndingNoticeBatchOutcome, EndingNoticesSummary } from './flows/ending-notices';
export {
  AcceptOffer,
  AcknowledgeEndingNotice,
  AdmitToPanel,
  AdvanceReferral,
  AgreeToWithdrawEndingNotice,
  AmendEndingNotice,
  ApplyEngagementRateRaise,
  ApproveEndingNotices,
  AttributeReferral,
  BeginEndingNoticeBatch,
  BlockEndingNotice,
  CancelEndingNotices,
  CloseEngagementStaffing,
  CloseForecastWeeks,
  CompleteOnboardingStep,
  ComposeOffer,
  ComputeDemandForecasts,
  ComputeMatches,
  ComputeOfferParity,
  ComputeOverrideRates,
  ComputeScheduledMatches,
  ConfirmPanelSpec,
  ConfirmWaitlistSubscription,
  CountersignDocument,
  CreatePanel,
  CreateReferralLink,
  DeclineOffer,
  DeleteCandidateFeatures,
  DiscardPanelSpecDraft,
  DisqualifyReferral,
  DraftMatchingPolicy,
  DraftPanelSpec,
  DrainWaitlistNotifications,
  EndPlacement,
  EndPlacements,
  ExpireOffer,
  ExpireOffers,
  ExpireReferralAttributions,
  ExtendPlacement,
  ExtendSigningDeadline,
  IssueEndingNotice,
  IssueEndingNotices,
  IssuePlannedEndNotices,
  LeavePanel,
  LinkWaitlistSubscriptions,
  MarkPlacementReady,
  MarkReadyOnStartDate,
  NotifyWaitlist,
  PostponePlacementStart,
  PrepareEndingNotices,
  PromoteFromWaitlist,
  PublishExpectedWait,
  PublishExpectedWaits,
  PublishMatchingPolicy,
  PurgeUnconfirmedWaitlist,
  QualifyReferral,
  RaisePlacementRate,
  RebuildCandidateFeatures,
  RecordBackgroundCheck,
  ReducePlacementHours,
  RefreshCandidateFeatures,
  RejectEndingNotices,
  RemindUnacknowledgedNotices,
  ReorderWaitlist,
  RequestPanelSpecChange,
  RequestPlacementEnd,
  RetryBlockedNotices,
  ReviseOffer,
  RevokeReferralLink,
  RunEndingNoticeBatches,
  SavePanelSpecDraft,
  SendOffers,
  SendReferralInvite,
  SetPanelIntake,
  SetReferralTargetStatus,
  SettleEndingNoticeBatch,
  SignEngagementDocuments,
  StartPlacement,
  SubscribeToWaitlist,
  SuppressWaitlistSubscription,
  UnsubscribeFromWaitlist,
  WaitlistForPanel,
  WithdrawEndingNotice,
  WithdrawOffer,
};
