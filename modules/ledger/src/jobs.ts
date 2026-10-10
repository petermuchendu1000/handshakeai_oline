/**
 * 20's scheduled jobs (20 §7, ADR-0020): each becomes a `platform.schedules` row dispatched through
 * `POST /api/jobs/<job>`, run as `systemActor(<jobName>)`. Cron times are UTC from 20 §7. The freeze and render
 * Workflows (`ledger.freeze_quarter`, `ledger.render_publication`) are started by their commands and events, not by a
 * schedule; `resign_artifacts` is started by RB-14, not a cron.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { CHECKPOINT_JOB, COMPUTE_LIVE_JOB, COMPUTE_PROJECT_JOB, ComputeMetrics } from './commands/compute';
import { ActivateDefinitionVersion, ACTIVATE_DEFINITION_VERSIONS_JOB } from './commands/registry';
import { OpenQuarter, OPEN_QUARTER_JOB, StartFreezeComputation, START_FREEZE_JOB } from './commands/freeze';
import { PublishDuePublications, PUBLISH_SCHEDULED_JOB } from './commands/publish';
import { quarterOf } from './domain/periods';

export type { JobDeclaration };

const now = () => new Date().toISOString().slice(0, 10);

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: COMPUTE_LIVE_JOB, cron: '7 * * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all', command: ComputeMetrics, input: (run) => ({ runId: run.runId, kind: 'live' as const, periodType: 'rolling_30d' as const }) }),
  defineJob({ jobName: COMPUTE_PROJECT_JOB, cron: '20 3 * * *', kind: 'short', maxRuntimeSeconds: 300, isCommitmentCritical: false, environmentScope: 'all', command: ComputeMetrics, input: (run) => ({ runId: run.runId, kind: 'project' as const, periodType: 'quarter' as const }) }),
  defineJob({ jobName: CHECKPOINT_JOB, cron: '40 2 * * 1', kind: 'short', maxRuntimeSeconds: 300, isCommitmentCritical: false, environmentScope: 'all', command: ComputeMetrics, input: (run) => ({ runId: run.runId, kind: 'checkpoint' as const, periodType: 'week' as const }) }),
  defineJob({ jobName: OPEN_QUARTER_JOB, cron: '5 0 1 1,4,7,10 *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: OpenQuarter, input: () => ({ quarter: quarterOf(now()) }) }),
  defineJob({ jobName: START_FREEZE_JOB, cron: '15 4 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: StartFreezeComputation, input: () => ({ quarter: quarterOf(now()) }) }),
  defineJob({ jobName: ACTIVATE_DEFINITION_VERSIONS_JOB, cron: '10 0 1 1,4,7,10 *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: ActivateDefinitionVersion, input: () => ({}) }),
  defineJob({ jobName: PUBLISH_SCHEDULED_JOB, cron: '* * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'production', command: PublishDuePublications, input: () => ({}) }),
];
