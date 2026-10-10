/**
 * 19's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/record` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { ApplyForLevel } from './commands/apply-for-level';
import { ApplyLevelChangeFromAppeal } from './commands/apply-level-change-from-appeal';
import { ApplyRecordSharingPause } from './commands/apply-record-sharing-pause';
import { ApproveRecordDescription } from './commands/approve-record-description';
import { AssignInitialLevel } from './commands/assign-initial-level';
import { AssignLetterSigner } from './commands/assign-letter-signer';
import { AssignPromotionDecider } from './commands/assign-promotion-decider';
import { CreateRecordEntry } from './commands/create-record-entry';
import { CreateSectorDefault } from './commands/create-sector-default';
import { CreateShareLink } from './commands/create-share-link';
import { DecidePromotion } from './commands/decide-promotion';
import { DeclineRecordDescription } from './commands/decline-record-description';
import { DeclineReferenceLetter } from './commands/decline-reference-letter';
import { DisablePublicRecord } from './commands/disable-public-record';
import { DraftLevelCriteria } from './commands/draft-level-criteria';
import { EnablePublicRecord } from './commands/enable-public-record';
import { EraseOnAccountDeletion } from './commands/erase-on-account-deletion';
import { EvaluateLevelCriteria } from './commands/evaluate-level-criteria';
import { ApplyAppealRemedies, ApplyQualificationResult, CheckLevelRateCards, NoteChallengeOpened, RecheckAssignmentsAfterRestriction, RecordCalibrationOutcome, RefreshPractitionerRecord, RemoveWithdrawnCredential, SyncPublicHandle } from './commands/event-handlers';
import { FinaliseRecordEntry } from './commands/finalise-record-entry';
import { GenerateLetterDraft } from './commands/generate-letter-draft';
import { IssueVerifyCode } from './commands/issue-verify-code';
import { LapseRecordDescriptions } from './commands/lapse-record-descriptions';
import { LiftRecordSharingPause } from './commands/lift-record-sharing-pause';
import { OpenLetterDraft } from './commands/open-letter-draft';
import { PromoteLevel } from './commands/promote-level';
import { ProposeRecordDescription } from './commands/propose-record-description';
import { PublishLevelCriteria } from './commands/publish-level-criteria';
import { ReassignLetterSigner } from './commands/reassign-letter-signer';
import { ReassignPromotionDecider } from './commands/reassign-promotion-decider';
import { RefreshEntryFacts } from './commands/refresh-entry-facts';
import { RenderLetterPdf, RenderRecordPdf } from './commands/render-pdfs';
import { RequestPromotionCalibration } from './commands/request-promotion-calibration';
import { RequestRecordPdf } from './commands/request-record-pdf';
import { RequestReferenceLetter } from './commands/request-reference-letter';
import { RestoreRecordEntry } from './commands/restore-record-entry';
import { RevokeShareLink } from './commands/revoke-share-link';
import { RevokeVerifyCode } from './commands/revoke-verify-code';
import { EraseAfterDeletion, ExpireShareLinks, PromotionClockWatch, PurgeEphemeralLinks, RebuildLevelProjections, RemindDescriptionApprovers, ResignCodes, VerifySignatureSample } from './commands/run-record-housekeeping';
import { AssignLetterSignersSweep, FinaliseSweep, LetterSigningWatch, RefreshEntryFactsSweep } from './commands/run-record-sweeps';
import { SaveLetterDraft } from './commands/save-letter-draft';
import { SaveLevelCriteria } from './commands/save-level-criteria';
import { SetEntryVisibility } from './commands/set-entry-visibility';
import { SetIndexable } from './commands/set-indexable';
import { SignReferenceLetter } from './commands/sign-reference-letter';
import { StartAnotherCalibrationRound } from './commands/start-another-calibration-round';
import { SupersedeRecordEntry } from './commands/supersede-record-entry';
import { UpdateRecordSettings } from './commands/update-record-settings';
import { WithdrawLetterRequest } from './commands/withdraw-letter-request';
import { WithdrawNamedCredit } from './commands/withdraw-named-credit';
import { WithdrawPromotionApplication } from './commands/withdraw-promotion-application';
import { getPublicRecord } from './queries/get-public-record';
import { getRecord } from './queries/get-record';
import { getShareLinkToken, getSharingSettings } from './queries/get-sharing-settings';
import { getReferenceLetter, listLetterRequestsForSigner, listReferenceLetters } from './queries/letters';
import { getLevel, getLevelLadder, getLevelProgress, listLevelCriteriaVersions, listLevels } from './queries/levels';
import { exportPractitionerData, getPromotionApplication, getRecordSummary, listPromotionQueue, listRecordDescriptions } from './queries/misc';
import { resolveShareLink } from './queries/resolve-share-link';
import { getSigningKeys, getVerifyPayload, verifyCode } from './queries/verify-code';

export const commands: readonly AnyCommandDefinition[] = [
  ApplyForLevel,
  ApplyLevelChangeFromAppeal,
  ApplyRecordSharingPause,
  ApproveRecordDescription,
  AssignInitialLevel,
  AssignLetterSigner,
  AssignPromotionDecider,
  CreateRecordEntry,
  CreateSectorDefault,
  CreateShareLink,
  DecidePromotion,
  DeclineRecordDescription,
  DeclineReferenceLetter,
  DisablePublicRecord,
  DraftLevelCriteria,
  EnablePublicRecord,
  EraseOnAccountDeletion,
  EvaluateLevelCriteria,
  SyncPublicHandle,
  NoteChallengeOpened,
  RefreshPractitionerRecord,
  RecordCalibrationOutcome,
  RemoveWithdrawnCredential,
  RecheckAssignmentsAfterRestriction,
  ApplyAppealRemedies,
  CheckLevelRateCards,
  ApplyQualificationResult,
  FinaliseRecordEntry,
  GenerateLetterDraft,
  IssueVerifyCode,
  LapseRecordDescriptions,
  LiftRecordSharingPause,
  OpenLetterDraft,
  PromoteLevel,
  ProposeRecordDescription,
  PublishLevelCriteria,
  ReassignLetterSigner,
  ReassignPromotionDecider,
  RefreshEntryFacts,
  RenderRecordPdf,
  RenderLetterPdf,
  RequestPromotionCalibration,
  RequestRecordPdf,
  RequestReferenceLetter,
  RestoreRecordEntry,
  RevokeShareLink,
  RevokeVerifyCode,
  ExpireShareLinks,
  PurgeEphemeralLinks,
  RebuildLevelProjections,
  VerifySignatureSample,
  ResignCodes,
  EraseAfterDeletion,
  RemindDescriptionApprovers,
  PromotionClockWatch,
  RefreshEntryFactsSweep,
  FinaliseSweep,
  AssignLetterSignersSweep,
  LetterSigningWatch,
  SaveLetterDraft,
  SaveLevelCriteria,
  SetEntryVisibility,
  SetIndexable,
  SignReferenceLetter,
  StartAnotherCalibrationRound,
  SupersedeRecordEntry,
  UpdateRecordSettings,
  WithdrawLetterRequest,
  WithdrawNamedCredit,
  WithdrawPromotionApplication,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getPublicRecord,
  getRecord,
  getSharingSettings,
  getShareLinkToken,
  listReferenceLetters,
  getReferenceLetter,
  listLetterRequestsForSigner,
  getLevelLadder,
  getLevelProgress,
  getLevel,
  listLevels,
  listLevelCriteriaVersions,
  getRecordSummary,
  listPromotionQueue,
  getPromotionApplication,
  exportPractitionerData,
  listRecordDescriptions,
  resolveShareLink,
  verifyCode,
  getVerifyPayload,
  getSigningKeys,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export {
  ApplyAppealRemedies,
  ApplyForLevel,
  ApplyLevelChangeFromAppeal,
  ApplyQualificationResult,
  ApplyRecordSharingPause,
  ApproveRecordDescription,
  AssignInitialLevel,
  AssignLetterSigner,
  AssignLetterSignersSweep,
  AssignPromotionDecider,
  CheckLevelRateCards,
  CreateRecordEntry,
  CreateSectorDefault,
  CreateShareLink,
  DecidePromotion,
  DeclineRecordDescription,
  DeclineReferenceLetter,
  DisablePublicRecord,
  DraftLevelCriteria,
  EnablePublicRecord,
  EraseAfterDeletion,
  EraseOnAccountDeletion,
  EvaluateLevelCriteria,
  ExpireShareLinks,
  FinaliseRecordEntry,
  FinaliseSweep,
  GenerateLetterDraft,
  IssueVerifyCode,
  LapseRecordDescriptions,
  LetterSigningWatch,
  LiftRecordSharingPause,
  NoteChallengeOpened,
  OpenLetterDraft,
  PromoteLevel,
  PromotionClockWatch,
  ProposeRecordDescription,
  PublishLevelCriteria,
  PurgeEphemeralLinks,
  ReassignLetterSigner,
  ReassignPromotionDecider,
  RebuildLevelProjections,
  RecheckAssignmentsAfterRestriction,
  RecordCalibrationOutcome,
  RefreshEntryFacts,
  RefreshEntryFactsSweep,
  RefreshPractitionerRecord,
  RemindDescriptionApprovers,
  RemoveWithdrawnCredential,
  RenderLetterPdf,
  RenderRecordPdf,
  RequestPromotionCalibration,
  RequestRecordPdf,
  RequestReferenceLetter,
  ResignCodes,
  RestoreRecordEntry,
  RevokeShareLink,
  RevokeVerifyCode,
  SaveLetterDraft,
  SaveLevelCriteria,
  SetEntryVisibility,
  SetIndexable,
  SignReferenceLetter,
  StartAnotherCalibrationRound,
  SupersedeRecordEntry,
  SyncPublicHandle,
  UpdateRecordSettings,
  VerifySignatureSample,
  WithdrawLetterRequest,
  WithdrawNamedCredit,
  WithdrawPromotionApplication,
};
