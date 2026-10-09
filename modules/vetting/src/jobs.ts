/**
 * Vetting's scheduled jobs (12 §7, ADR-0020, 31 §9): each a `platform.schedules` row dispatched by the one minute
 * cron through `/api/jobs/<job>`, running its command as `systemActor(jobName)`. Event-triggered rows of 12 §7
 * (`convert_intent`, `propose_capacity_waitlist`, `reevaluate_jurisdiction`) are the subscribers in subscribers.ts.
 * Jobs that call a provider (`generate_ai_summary`, `reconcile_screening_bookings`) are `flowJobs`: the jobs route
 * has no hook for a flow yet (reported); until it has, they run from the flow runner the composition root exposes.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { DELETE_RECORDINGS_JOB, DeleteScreeningRecordings, GRADER_HANDOVER_JOB, HandOverGrading, PURGE_INTENTS_JOB, PurgeApplicationIntents, RECONCILE_CLOCKS_JOB, ReconcileApplicationClocks, REDACT_JOB, RedactDecidedApplications, REFRESH_NIGHTLY_JOB, RefreshChecklistsNightly } from './commands/housekeeping';
import { EXPIRE_ATTEMPTS_JOB, ExpireQualificationAttempt } from './commands/withdraw-qualification-attempt';

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: PURGE_INTENTS_JOB, cron: '20 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: PurgeApplicationIntents, input: () => ({}) }),
  defineJob({ jobName: REFRESH_NIGHTLY_JOB, cron: '5 5 * * *', kind: 'short', maxRuntimeSeconds: 300, isCommitmentCritical: false, environmentScope: 'all', command: RefreshChecklistsNightly, input: () => ({}) }),
  defineJob({ jobName: RECONCILE_CLOCKS_JOB, cron: '25 4 * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all', command: ReconcileApplicationClocks, input: () => ({}) }),
  defineJob({ jobName: EXPIRE_ATTEMPTS_JOB, cron: '10 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: ExpireQualificationAttempt, input: () => ({}) }),
  defineJob({ jobName: GRADER_HANDOVER_JOB, cron: '35 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: HandOverGrading, input: () => ({}) }),
  defineJob({ jobName: DELETE_RECORDINGS_JOB, cron: '40 3 * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all', command: DeleteScreeningRecordings, input: () => ({}) }),
  defineJob({ jobName: REDACT_JOB, cron: '50 3 * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all', command: RedactDecidedApplications, input: () => ({}) }),
];

export interface FlowJobDeclaration {
  readonly jobName: `vetting.${string}`;
  readonly cron: string;
  readonly isCommitmentCritical: boolean;
  readonly description: string;
}

/** Provider-calling jobs (12 §7) run by `runFlowJob` in flows/jobs.ts. */
export const flowJobs: readonly FlowJobDeclaration[] = [
  { jobName: 'vetting.generate_ai_summary', cron: '*/5 * * * *', isCommitmentCritical: false, description: 'Generate queued AI-assist summaries (flag vetting.ai_assist).' },
  { jobName: 'vetting.reconcile_screening_bookings', cron: '*/30 * * * *', isCommitmentCritical: false, description: 'Reconcile Cal.com bookings with screening conversations (v1).' },
];
