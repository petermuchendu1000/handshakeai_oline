'use server';
/**
 * Server Actions for module 13's pages (00 §10: one action per command; each re-resolves the actor and redirects
 * with `?notice=` or `?error=CODE&ref=`, so every form works without JavaScript). Lab-portal, ops-console and
 * practitioner actions live together because they call the same module and share `./server`.
 */
import {
  AcknowledgeEngagementNotice,
  ApproveStandardVersion,
  CommentOnSowClause,
  CommentOnStandardClause,
  CreateProjectScope,
  DisqualifyLead,
  PauseProject,
  PublishStandardRelease,
  QualifyLead,
  RecordLeadContact,
  RequestSowChanges,
  ResolveSowComment,
  ResumeProject,
  SaveScopeStep,
  SetProjectBillingRef,
  SignSow,
  SubmitScopeForReview,
  WithdrawScope,
  WithdrawStandardRelease,
} from '@pantheons/labs';
import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';
import { bool, finish, idempotencyKey, list, num, str, strOrNull } from './server';

const SCOPE = (projectId: string) => `/projects/${projectId}/scope`;
const SOW = (projectId: string) => `/projects/${projectId}/sow`;
const PROJECT = (projectId: string) => `/projects/${projectId}`;
const STANDARDS = (projectId: string) => `/projects/${projectId}/standards`;
const NOTICES = (engagementId: string) => `/engagements/${engagementId}/notices`;

// ------------------------------------------------------------------------------------------------------------------
// L-02 scoping wizard
// ------------------------------------------------------------------------------------------------------------------

/** The answers for one wizard step, read from the step's own form fields (`domain/scope.ts` `ScopeStepAnswers`). */
function scopeAnswers(stepKey: string, form: FormData): Record<string, unknown> {
  const drop = <T extends Record<string, unknown>>(o: T): Record<string, unknown> =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0) && v !== ''));
  switch (stepKey) {
    case 'objective':
      return drop({
        dataPurpose: strOrNull(form, 'dataPurpose'),
        targetBehaviour: strOrNull(form, 'targetBehaviour'),
        recurrence: strOrNull(form, 'recurrence'),
        sectorDisclosure: strOrNull(form, 'sectorDisclosure'),
      });
    case 'brief_types':
      return drop({ briefTypeCodes: list(form, 'briefTypeCodes'), customDescription: strOrNull(form, 'customDescription') });
    case 'fields_credentials':
      return drop({
        fieldIds: list(form, 'fieldIds'),
        minYearsInPractice: num(form, 'minYearsInPractice'),
        currentPracticeRequired: bool(form, 'currentPracticeRequired'),
        languages: str(form, 'languages').split(/[,\s]+/).filter((v) => /^[a-z]{2,3}(-[A-Z]{2})?$/.test(v)),
      });
    case 'volume_timeline':
      return drop({
        itemsTotal: num(form, 'itemsTotal'),
        itemsPerWeek: num(form, 'itemsPerWeek'),
        startOn: strOrNull(form, 'startOn'),
        deadlineOn: strOrNull(form, 'deadlineOn'),
        rampPreference: strOrNull(form, 'rampPreference'),
        recruitNewPanel: bool(form, 'recruitNewPanel'),
      });
    case 'quality_targets':
      return drop({
        agreementTargetBps: num(form, 'agreementTargetBps'),
        referenceVerdicts: strOrNull(form, 'referenceVerdicts'),
        reviewDepthBps: num(form, 'reviewDepthBps'),
        dualAuthoringBps: num(form, 'dualAuthoringBps'),
        authenticityLevel: strOrNull(form, 'authenticityLevel'),
        harmfulContentCategories: list(form, 'harmfulContentCategories'),
        protectedNoteAcknowledged: bool(form, 'protectedNoteAcknowledged'),
      });
    case 'security_tier':
      return drop({ tier: strOrNull(form, 'tier'), retentionDays: num(form, 'retentionDays'), dataRegion: strOrNull(form, 'dataRegion') });
    default:
      return {};
  }
}

export async function createProjectScopeAction(form: FormData): Promise<void> {
  const { actor } = await requireActor('/projects/new');
  const result = await runCommand(CreateProjectScope, actor, {
    projectName: str(form, 'projectName'),
    objective: strOrNull(form, 'objective'),
    timeZone: str(form, 'timeZone') || actor.timeZone || 'UTC',
  });
  if (result.ok) await finish(result, actor, '/projects/new', 'L-02', 'scopeStarted', SCOPE(result.value.projectId));
  await finish(result, actor, '/projects/new', 'L-02');
}

export async function saveScopeStepAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const stepKey = str(form, 'stepKey');
  const nextStep = strOrNull(form, 'nextStep');
  const { actor } = await requireActor(SCOPE(projectId));
  const result = await runCommand(SaveScopeStep, actor, {
    scopeId: str(form, 'scopeId'),
    stepKey: stepKey as 'objective',
    answers: scopeAnswers(stepKey, form),
    lockVersion: num(form, 'lockVersion') ?? 0,
    dpaAcceptedVersionId: null,
  });
  const back = `${SCOPE(projectId)}?step=${encodeURIComponent(stepKey)}`;
  if (result.ok && nextStep !== null) await finish(result, actor, back, 'L-02', 'saved', `${SCOPE(projectId)}?step=${encodeURIComponent(nextStep)}`);
  await finish(result, actor, back, 'L-02');
}

export async function submitScopeAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(SCOPE(projectId));
  const result = await runCommand(SubmitScopeForReview, actor, { scopeId: str(form, 'scopeId') });
  await finish(result, actor, SCOPE(projectId), 'L-02', 'scopeSubmitted');
}

export async function withdrawScopeAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(SCOPE(projectId));
  const result = await runCommand(WithdrawScope, actor, { scopeId: str(form, 'scopeId') });
  if (result.ok) await finish(result, actor, SCOPE(projectId), 'L-02', 'scopeWithdrawn', '/');
  await finish(result, actor, SCOPE(projectId), 'L-02');
}

// ------------------------------------------------------------------------------------------------------------------
// L-03 statement of work
// ------------------------------------------------------------------------------------------------------------------

export async function commentOnSowClauseAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(SOW(projectId));
  const result = await runCommand(CommentOnSowClause, actor, {
    sowVersionId: str(form, 'sowVersionId'),
    clauseKey: str(form, 'clauseKey'),
    body: str(form, 'body'),
    parentCommentId: strOrNull(form, 'parentCommentId'),
  });
  await finish(result, actor, SOW(projectId), 'L-03', 'commentPosted');
}

export async function resolveSowCommentAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(SOW(projectId));
  const result = await runCommand(ResolveSowComment, actor, { commentId: str(form, 'commentId') });
  await finish(result, actor, SOW(projectId), 'L-03', 'commentResolved');
}

export async function requestSowChangesAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(SOW(projectId));
  const result = await runCommand(RequestSowChanges, actor, {
    sowVersionId: str(form, 'sowVersionId'),
    summary: str(form, 'summary'),
    clauseKey: str(form, 'clauseKey') || 'general',
  });
  await finish(result, actor, SOW(projectId), 'L-03', 'changesRequested');
}

export async function signSowAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(SOW(projectId));
  const result = await runCommand(SignSow, actor, {
    sowVersionId: str(form, 'sowVersionId'),
    typedName: str(form, 'typedName'),
    signerTitle: strOrNull(form, 'signerTitle'),
    displayedContentSha256: str(form, 'displayedContentSha256'),
    reauthAt: null,
    ipRegion: null,
  });
  await finish(result, actor, SOW(projectId), 'L-03', 'sowSigned');
}

// ------------------------------------------------------------------------------------------------------------------
// L-04 / A-07 project
// ------------------------------------------------------------------------------------------------------------------

export async function pauseProjectAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(PROJECT(projectId));
  const result = await runCommand(PauseProject, actor, {
    projectId,
    pauseReason: str(form, 'pauseReason') as 'client_request',
    expectedResumeOn: strOrNull(form, 'expectedResumeOn'),
    reasoning: str(form, 'reasoning'),
    noticeWhy: str(form, 'noticeWhy'),
  });
  await finish(result, actor, PROJECT(projectId), 'L-04', 'projectPaused');
}

export async function resumeProjectAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(PROJECT(projectId));
  const result = await runCommand(ResumeProject, actor, {
    projectId,
    reasoning: str(form, 'reasoning'),
    noticeWhy: str(form, 'noticeWhy'),
  });
  await finish(result, actor, PROJECT(projectId), 'L-04', 'projectResumed');
}

export async function setProjectBillingRefAction(form: FormData): Promise<void> {
  const { actor } = await requireActor('/billing');
  const result = await runCommand(SetProjectBillingRef, actor, {
    projectId: str(form, 'projectId'),
    poNumber: strOrNull(form, 'poNumber'),
    lockVersion: num(form, 'lockVersion') ?? 0,
  });
  await finish(result, actor, '/billing', 'L-22', 'poSaved');
}

// ------------------------------------------------------------------------------------------------------------------
// L-05 / A-09 Standards
// ------------------------------------------------------------------------------------------------------------------

export async function commentOnStandardClauseAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const path = `${STANDARDS(projectId)}?version=${encodeURIComponent(str(form, 'standardVersionId'))}`;
  const { actor } = await requireActor(STANDARDS(projectId));
  const result = await runCommand(CommentOnStandardClause, actor, {
    standardVersionId: str(form, 'standardVersionId'),
    clauseKey: strOrNull(form, 'clauseKey'),
    kind: (strOrNull(form, 'kind') ?? 'comment') as 'comment',
    body: str(form, 'body'),
    parentCommentId: null,
    sourceLabIssueId: null,
  });
  await finish(result, actor, path, 'L-05', 'commentPosted');
}

export async function approveStandardVersionAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const path = `${STANDARDS(projectId)}?version=${encodeURIComponent(str(form, 'standardVersionId'))}`;
  const { actor } = await requireActor(STANDARDS(projectId));
  const result = await runCommand(ApproveStandardVersion, actor, {
    standardVersionId: str(form, 'standardVersionId'),
    decision: str(form, 'decision') as 'approved',
    contentSha256: str(form, 'contentSha256'),
  });
  await finish(result, actor, path, 'L-05', 'approvalRecorded');
}

export async function publishStandardReleaseAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const path = `${STANDARDS(projectId)}?version=${encodeURIComponent(str(form, 'standardVersionId'))}`;
  const { actor } = await requireActor(STANDARDS(projectId));
  const result = await runCommand(PublishStandardRelease, actor, {
    standardVersionId: str(form, 'standardVersionId'),
    changeType: str(form, 'changeType') as 'clarification',
    reasonForPractitioners: str(form, 'reasonForPractitioners'),
    effectiveAt: strOrNull(form, 'effectiveAt'),
    graceEndsAt: strOrNull(form, 'graceEndsAt'),
    requiresRetraining: bool(form, 'requiresRetraining'),
    refresherTrainingModuleId: strOrNull(form, 'refresherTrainingModuleId'),
    recalibrationRequested: bool(form, 'recalibrationRequested'),
    goldSetImpact: (strOrNull(form, 'goldSetImpact') ?? 'none') as 'none',
    secondApproverUserId: strOrNull(form, 'secondApproverUserId'),
    legalApproverUserId: strOrNull(form, 'legalApproverUserId'),
    reasoning: str(form, 'reasoning'),
  });
  await finish(result, actor, path, 'A-09', 'releasePublished');
}

export async function withdrawStandardReleaseAction(form: FormData): Promise<void> {
  const projectId = str(form, 'projectId');
  const { actor } = await requireActor(STANDARDS(projectId));
  const result = await runCommand(WithdrawStandardRelease, actor, {
    standardReleaseId: str(form, 'standardReleaseId'),
    withdrawalReason: str(form, 'withdrawalReason'),
    secondApproverUserId: str(form, 'secondApproverUserId'),
    reasoning: str(form, 'reasoning'),
  });
  await finish(result, actor, STANDARDS(projectId), 'A-09', 'releaseWithdrawn');
}

// ------------------------------------------------------------------------------------------------------------------
// A-06 leads
// ------------------------------------------------------------------------------------------------------------------

export async function recordLeadContactAction(form: FormData): Promise<void> {
  const leadId = str(form, 'leadId');
  const path = `/projects/leads/${leadId}`;
  const { actor } = await requireActor(path);
  const result = await runCommand(RecordLeadContact, actor, { leadId, channel: str(form, 'channel') as 'email' });
  await finish(result, actor, path, 'A-06', 'leadContacted');
}

export async function qualifyLeadAction(form: FormData): Promise<void> {
  const leadId = str(form, 'leadId');
  const path = `/projects/leads/${leadId}`;
  const { actor } = await requireActor(path);
  const result = await runCommand(QualifyLead, actor, { leadId });
  await finish(result, actor, path, 'A-06', 'leadQualified');
}

export async function disqualifyLeadAction(form: FormData): Promise<void> {
  const leadId = str(form, 'leadId');
  const path = `/projects/leads/${leadId}`;
  const { actor } = await requireActor(path);
  const result = await runCommand(DisqualifyLead, actor, { leadId, reason: str(form, 'reason') as 'not_a_fit' });
  await finish(result, actor, path, 'A-06', 'leadDisqualified');
}

// ------------------------------------------------------------------------------------------------------------------
// E-24 / E-25 practitioner acknowledgement
// ------------------------------------------------------------------------------------------------------------------

export async function acknowledgeNoticeAction(form: FormData): Promise<void> {
  const engagementId = str(form, 'engagementId');
  const { actor } = await requireActor(NOTICES(engagementId));
  const result = await runCommand(AcknowledgeEngagementNotice, actor, { engagementNoticeId: str(form, 'engagementNoticeId') });
  await finish(result, actor, NOTICES(engagementId), 'E-25', 'noticeAcknowledged');
}

/** Kept so a page can mint a key for a command that requires one without importing `./server` itself. */
export const newIdempotencyKey = async (prefix: string): Promise<string> => idempotencyKey(prefix);
