/**
 * Delivery's scheduled jobs (21 §7; ADR-0003, ADR-0020). Each is a `platform.schedules` row dispatched through
 * `POST /api/jobs/<jobName>`, which runs the command as `systemActor(jobName)`. The bucket-push Workflows
 * (`prepare_batch`, `push_to_destination`, `retry_failed_deliveries`) are v1 features; at MVP (download-only) the
 * acting jobs are auto-acceptance and retention expiry, with the rest surfacing work on A-07.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { AutoAcceptDueBatches, ExpireDueDownloads, FlagLateSchedules, PlanDueBatches, RetireDueSchemas, ReverifyDueDestinations } from './commands/job-commands';

const short = { kind: 'short' as const, maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...short, jobName: 'delivery.plan_batches', cron: '25 2 * * *', command: PlanDueBatches, input: () => ({}) }),
  // Billing depends on acceptance, so auto-accept is commitment-critical.
  defineJob({ ...short, jobName: 'delivery.auto_accept_batches', cron: '20 * * * *', isCommitmentCritical: true, command: AutoAcceptDueBatches, input: () => ({}) }),
  defineJob({ ...short, jobName: 'delivery.flag_late_schedules', cron: '5 1 * * *', command: FlagLateSchedules, input: () => ({}) }),
  defineJob({ ...short, jobName: 'delivery.expire_batch_downloads', cron: '35 3 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: true, command: ExpireDueDownloads, input: () => ({}) }),
  defineJob({ ...short, jobName: 'delivery.retire_export_schemas', cron: '55 3 * * *', command: RetireDueSchemas, input: () => ({}) }),
  defineJob({ ...short, jobName: 'delivery.reverify_destinations', cron: '45 4 * * *', command: ReverifyDueDestinations, input: () => ({}) }),
];

export type { JobDeclaration };
