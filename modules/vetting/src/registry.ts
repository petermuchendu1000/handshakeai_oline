/**
 * Vetting's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/vetting` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { AddCaseNote } from './commands/add-case-note';
import { ApplyAiAssistSummary, GenerateAiAssistSummary } from './commands/ai-assist';
import { ApplyAppealOutcome } from './commands/apply-appeal-outcome';
import { ApproveVettingDecision } from './commands/approve-vetting-decision';
import { AssignApplication } from './commands/assign-application';
import { AssignQualificationGrader } from './commands/assign-qualification-grader';
import { ConfirmCapacityWaitlist } from './commands/confirm-capacity-waitlist';
import { ConvertApplicationIntent } from './commands/convert-application-intent';
import { DecideApplication } from './commands/decide-application';
import { DiscardVettingDecisionDraft } from './commands/discard-vetting-decision-draft';
import { DraftQualificationVersion } from './commands/draft-qualification-version';
import { DraftVettingDecision } from './commands/draft-vetting-decision';
import { DeleteScreeningRecordings, EraseApplicantTexts, HandOverGrading, MarkOverdue, PurgeApplicationIntents, ReconcileApplicationClocks, RecordMembershipOutcome, RecordRequestedFileScan, RedactDecidedApplications, ReevaluateJurisdiction, RefreshAttemptChecklists, RefreshChecklistsNightly, RejectQualificationRework, RetargetApplications, WithdrawPractitionerApplications } from './commands/housekeeping';
import { IssueQualificationResult } from './commands/issue-qualification-result';
import { LinkQualificationToEngagement, UnlinkQualificationFromEngagement } from './commands/link-qualification';
import { MarkApplicationComplete } from './commands/mark-application-complete';
import { ProposeCapacityWaitlist } from './commands/propose-capacity-waitlist';
import { ProposeDecisionAfterResultRevision } from './commands/propose-decision-after-result-revision';
import { ProposeEligibilityDecline } from './commands/propose-eligibility-decline';
import { ProvideRequestedInformation } from './commands/provide-requested-information';
import { PublishQualificationVersion } from './commands/publish-qualification-version';
import { PublishScoreBandScheme } from './commands/publish-score-band-scheme';
import { RecordQualificationGrade } from './commands/record-qualification-grade';
import { RefreshApplicationChecklist } from './commands/refresh-application-checklist';
import { RequestMoreInformation } from './commands/request-more-information';
import { RetireQualification } from './commands/retire-qualification';
import { ReturnVettingDecision } from './commands/return-vetting-decision';
import { ReviseQualificationResult } from './commands/revise-qualification-result';
import { CancelScreeningConversation, ChooseScreeningFormat, CompleteScreeningConversation, FlagScreeningConversation, ResolveScreeningFlag, RevealScreeningRecording, ScheduleScreeningConversation, StartScreeningConversation } from './commands/screening';
import { SetJurisdictionEligibility } from './commands/set-jurisdiction-eligibility';
import { StartApplicationIntent } from './commands/start-application-intent';
import { StartApplication } from './commands/start-application';
import { StartQualificationAttempt } from './commands/start-qualification-attempt';
import { SubmitQualificationAttempt } from './commands/submit-qualification-attempt';
import { WithdrawApplication } from './commands/withdraw-application';
import { ExpireQualificationAttempt, WithdrawQualificationAttempt } from './commands/withdraw-qualification-attempt';
import { getApplicationStatus, getApplyCard, getPendingApplicationIntent, listApplications } from './queries/applications';
import { getAiEvidenceBundle, listQueuedAiSummaries } from './queries/internal';
import { checkEligibility, exportPractitionerData, listJurisdictionEligibility } from './queries/public';
import { getQualificationQuery, getQualificationResultQuery, getQualificationRunSpec, getResultIssueForm, getScreeningConversationQuery, listQualificationsQuery } from './queries/qualifications';
import { getApplicantCase, getApplicantQueue, getVettingQueueCounts } from './queries/staff';

export const commands: readonly AnyCommandDefinition[] = [
  AddCaseNote,
  ApplyAiAssistSummary,
  ApplyAppealOutcome,
  ApproveVettingDecision,
  AssignApplication,
  AssignQualificationGrader,
  CancelScreeningConversation,
  ChooseScreeningFormat,
  CompleteScreeningConversation,
  ConfirmCapacityWaitlist,
  ConvertApplicationIntent,
  DecideApplication,
  DeleteScreeningRecordings,
  DiscardVettingDecisionDraft,
  DraftQualificationVersion,
  DraftVettingDecision,
  EraseApplicantTexts,
  ExpireQualificationAttempt,
  FlagScreeningConversation,
  GenerateAiAssistSummary,
  HandOverGrading,
  IssueQualificationResult,
  LinkQualificationToEngagement,
  MarkApplicationComplete,
  MarkOverdue,
  ProposeCapacityWaitlist,
  ProposeDecisionAfterResultRevision,
  ProposeEligibilityDecline,
  ProvideRequestedInformation,
  PublishQualificationVersion,
  PublishScoreBandScheme,
  PurgeApplicationIntents,
  ReconcileApplicationClocks,
  RecordMembershipOutcome,
  RecordQualificationGrade,
  RecordRequestedFileScan,
  RedactDecidedApplications,
  ReevaluateJurisdiction,
  RefreshApplicationChecklist,
  RefreshAttemptChecklists,
  RefreshChecklistsNightly,
  RejectQualificationRework,
  RequestMoreInformation,
  ResolveScreeningFlag,
  RetargetApplications,
  RetireQualification,
  ReturnVettingDecision,
  RevealScreeningRecording,
  ReviseQualificationResult,
  ScheduleScreeningConversation,
  SetJurisdictionEligibility,
  StartApplication,
  StartApplicationIntent,
  StartQualificationAttempt,
  StartScreeningConversation,
  SubmitQualificationAttempt,
  UnlinkQualificationFromEngagement,
  WithdrawApplication,
  WithdrawPractitionerApplications,
  WithdrawQualificationAttempt,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getApplyCard,
  getPendingApplicationIntent,
  getApplicationStatus,
  listApplications,
  listQueuedAiSummaries,
  getAiEvidenceBundle,
  checkEligibility,
  listJurisdictionEligibility,
  exportPractitionerData,
  listQualificationsQuery,
  getQualificationQuery,
  getQualificationRunSpec,
  getQualificationResultQuery,
  getResultIssueForm,
  getScreeningConversationQuery,
  getApplicantQueue,
  getApplicantCase,
  getVettingQueueCounts,
] as unknown as readonly QueryDefinition[];

export {
  AddCaseNote,
  ApplyAiAssistSummary,
  ApplyAppealOutcome,
  ApproveVettingDecision,
  AssignApplication,
  AssignQualificationGrader,
  CancelScreeningConversation,
  ChooseScreeningFormat,
  CompleteScreeningConversation,
  ConfirmCapacityWaitlist,
  ConvertApplicationIntent,
  DecideApplication,
  DeleteScreeningRecordings,
  DiscardVettingDecisionDraft,
  DraftQualificationVersion,
  DraftVettingDecision,
  EraseApplicantTexts,
  ExpireQualificationAttempt,
  FlagScreeningConversation,
  GenerateAiAssistSummary,
  HandOverGrading,
  IssueQualificationResult,
  LinkQualificationToEngagement,
  MarkApplicationComplete,
  MarkOverdue,
  ProposeCapacityWaitlist,
  ProposeDecisionAfterResultRevision,
  ProposeEligibilityDecline,
  ProvideRequestedInformation,
  PublishQualificationVersion,
  PublishScoreBandScheme,
  PurgeApplicationIntents,
  ReconcileApplicationClocks,
  RecordMembershipOutcome,
  RecordQualificationGrade,
  RecordRequestedFileScan,
  RedactDecidedApplications,
  ReevaluateJurisdiction,
  RefreshApplicationChecklist,
  RefreshAttemptChecklists,
  RefreshChecklistsNightly,
  RejectQualificationRework,
  RequestMoreInformation,
  ResolveScreeningFlag,
  RetargetApplications,
  RetireQualification,
  ReturnVettingDecision,
  RevealScreeningRecording,
  ReviseQualificationResult,
  ScheduleScreeningConversation,
  SetJurisdictionEligibility,
  StartApplication,
  StartApplicationIntent,
  StartQualificationAttempt,
  StartScreeningConversation,
  SubmitQualificationAttempt,
  UnlinkQualificationFromEngagement,
  WithdrawApplication,
  WithdrawPractitionerApplications,
  WithdrawQualificationAttempt,
};
export { subscribers } from './subscribers';
export { flowJobs, jobs, type FlowJobDeclaration } from './jobs';
export { VETTING_ERRORS, ALL_VETTING_ERROR_CODES } from './domain/errors';
export { ListQueuedAiSummaries, GetAiEvidenceBundle } from './queries/internal';
export { GetContactEmailHash } from './subscribers';
export * from './flows/runtime';
export { applySignedIn, applyFormSchema, convertPendingIntents, startApplicationIntentFlow, type ApplyForm } from './flows/apply';
export { generateAiSummaries, AI_PROMPT_VERSION } from './flows/ai-summary';
export { completeScreening, joinScreeningRoom } from './flows/screening';
export { runFlowJob } from './flows/jobs';
export { KNOWN_REASON_CODES, reasonCodesFor, sentenceCount } from './domain/decision';
export type { BotCheckPort, SchedulingPort, ScreeningObjectStore, ScreeningRoomPort, SensitiveObjectSealer, TextGenerationPort } from './domain/ports';
export { regionName } from './queries/public';
