/**
 * Quality's registrations without the `server-only` guard, so tests can load them. Production imports
 * `@pantheons/quality` (index.ts), which re-exports this behind the guard. The composition root reads `commands`,
 * `queries`, `subscribers`, `jobs` and `flags` from here (16 §5).
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import * as acceptIssue from './commands/accept-issue';
import * as actOnReferenceDisagreement from './commands/act-on-reference-disagreement';
import * as activateReviewPolicy from './commands/activate-review-policy';
import * as addGoldCandidate from './commands/add-gold-candidate';
import * as adjudicateGoldItem from './commands/adjudicate-gold-item';
import * as approveSubmission from './commands/approve-submission';
import * as assignGoldAdjudicators from './commands/assign-gold-adjudicators';
import * as assignRefereeToProject from './commands/assign-referee-to-project';
import * as assignSecondReferee from './commands/assign-second-referee';
import * as authenticity from './commands/authenticity';
import * as autoAcceptSubmission from './commands/auto-accept-submission';
import * as cancelCalibrationRound from './commands/cancel-calibration-round';
import * as cancelPilotRound from './commands/cancel-pilot-round';
import * as computeAgreement from './commands/compute-agreement';
import * as createGoldSet from './commands/create-gold-set';
import * as decideChallenge from './commands/decide-challenge';
import * as decideEscalatedReview from './commands/decide-escalated-review';
import * as decidePilot from './commands/decide-pilot';
import * as declineChallengeAssignment from './commands/decline-challenge-assignment';
import * as deleteDraftIssue from './commands/delete-draft-issue';
import * as draftGoldSetVersion from './commands/draft-gold-set-version';
import * as endRefereeAssignment from './commands/end-referee-assignment';
import * as escalateReview from './commands/escalate-review';
import * as eventHandlers from './commands/event-handlers';
import * as excludeAssessment from './commands/exclude-assessment';
import * as finaliseItemVerdict from './commands/finalise-item-verdict';
import * as flagGoldDispute from './commands/flag-gold-dispute';
import * as flagRefereeCalibration from './commands/flag-referee-calibration';
import * as jobCommands from './commands/job-commands';
import * as labIssues from './commands/lab-issues';
import * as markIssueAddressed from './commands/mark-issue-addressed';
import * as proposeRefereeQualification from './commands/propose-referee-qualification';
import * as publishAgreementMethodVersion from './commands/publish-agreement-method-version';
import * as publishGoldSetVersion from './commands/publish-gold-set-version';
import * as qualifyReferee from './commands/qualify-referee';
import * as raiseReviewIssue from './commands/raise-review-issue';
import * as recordCalibrationResult from './commands/record-calibration-result';
import * as recordOwnVerdict from './commands/record-own-verdict';
import * as registerCeilingReference from './commands/register-ceiling-reference';
import * as releaseReview from './commands/release-review';
import * as reopenIssue from './commands/reopen-issue';
import * as replyToIssue from './commands/reply-to-issue';
import * as reportIssueComment from './commands/report-issue-comment';
import * as requestRework from './commands/request-rework';
import * as resolveIssue from './commands/resolve-issue';
import * as retireGoldItem from './commands/retire-gold-item';
import * as reReview from './commands/re-review';
import * as reviseCalibrationResult from './commands/revise-calibration-result';
import * as sampleSubmission from './commands/sample-submission';
import * as saveChallengeDraft from './commands/save-challenge-draft';
import * as setRefereeStatus from './commands/set-referee-status';
import * as startCalibrationRound from './commands/start-calibration-round';
import * as startCeilingMeasurement from './commands/start-ceiling-measurement';
import * as startPilotRound from './commands/start-pilot-round';
import * as startReview from './commands/start-review';
import * as submitChallenge from './commands/submit-challenge';
import * as submitDoubleBlindReview from './commands/submit-double-blind-review';
import * as updateDraftIssue from './commands/update-draft-issue';
import * as withdrawChallenge from './commands/withdraw-challenge';
import * as withdrawIssue from './commands/withdraw-issue';
import * as withdrawRefereeQualification from './commands/withdraw-referee-qualification';
import * as calibrationQ from './queries/calibration';
import * as challengeQ from './queries/challenge';
import * as dashboardQ from './queries/dashboard';
import * as labIssueQ from './queries/lab-issues';
import * as pilotQ from './queries/pilot';
import * as qaQ from './queries/qa';
import * as referralQ from './queries/referrals';
import * as reviewQ from './queries/review';
import * as systemQ from './queries/system';

const modules = [
  acceptIssue, actOnReferenceDisagreement, activateReviewPolicy, addGoldCandidate, adjudicateGoldItem, approveSubmission, assignGoldAdjudicators,
  assignRefereeToProject, assignSecondReferee, authenticity, autoAcceptSubmission, cancelCalibrationRound, cancelPilotRound, computeAgreement, createGoldSet,
  decideChallenge, decideEscalatedReview, decidePilot, declineChallengeAssignment, deleteDraftIssue, draftGoldSetVersion, endRefereeAssignment, escalateReview,
  eventHandlers, excludeAssessment, finaliseItemVerdict, flagGoldDispute, flagRefereeCalibration, jobCommands, labIssues, markIssueAddressed,
  proposeRefereeQualification, publishAgreementMethodVersion, publishGoldSetVersion, qualifyReferee, raiseReviewIssue, recordCalibrationResult, recordOwnVerdict,
  registerCeilingReference, releaseReview, reopenIssue, replyToIssue, reportIssueComment, requestRework, resolveIssue, retireGoldItem, reReview,
  reviseCalibrationResult, sampleSubmission, saveChallengeDraft, setRefereeStatus, startCalibrationRound, startCeilingMeasurement, startPilotRound, startReview,
  submitChallenge, submitDoubleBlindReview, updateDraftIssue, withdrawChallenge, withdrawIssue, withdrawRefereeQualification,
];

const isCommand = (v: unknown): v is AnyCommandDefinition => typeof v === 'object' && v !== null && (v as { kind?: unknown }).kind === 'command';
const isQuery = (v: unknown): v is QueryDefinition => typeof v === 'object' && v !== null && 'descriptor' in v && 'handler' in v;

export const commands: readonly AnyCommandDefinition[] = modules.flatMap((m) => Object.values(m)).filter(isCommand);

export const queries: readonly QueryDefinition[] = [reviewQ, challengeQ, calibrationQ, qaQ, pilotQ, dashboardQ, labIssueQ, systemQ, referralQ]
  .flatMap((m) => Object.values(m))
  .filter(isQuery) as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export { configureQualityPorts, qualityPorts, type QualityPorts } from './runtime';
