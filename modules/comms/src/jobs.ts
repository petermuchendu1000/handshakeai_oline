/**
 * 22's scheduled jobs (22 §7, ADR-0020): each becomes a `platform.schedules` row and is dispatched through
 * `POST /api/jobs/<job>`, which runs the command as `systemActor(<jobName>)` in one transaction.
 *
 * Provider-calling jobs (Resend sends, lab webhook POSTs, provider reconciliation) are `kind: 'workflow'`: the door
 * runs the read-only step comms.PeekDeliveryQueue, and the whole flow is `workflows[jobName]` (registry.ts), the
 * same pattern as 18's anchoring workflow. Until the jobs Worker runs workflows (reported), the composition root
 * may run the flow from the door. Daily jobs use jittered minutes (R-141).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { DELIVER_MESSAGES_JOB } from './commands/deliver-message';
import { DELIVER_WEBHOOKS_JOB } from './commands/deliver-webhook';
import {
  CheckLintDrift,
  EXPIRE_REPLY_ROUTES_JOB,
  ExpireReplyRoutes,
  LINT_DRIFT_JOB,
  RIGHTS_DELIVERY_WATCH_JOB,
  SWEEP_DEFERRED_JOB,
  SweepDeferred,
  SYNC_CATALOGUE_JOB,
  SyncCatalogue,
  WatchRightsDelivery,
} from './commands/jobs-maintenance';
import { BUDGET_MONITOR_JOB, MonitorSendBudget } from './commands/monitor-send-budget';
import { PeekDeliveryQueue } from './commands/peek-delivery-queue';
import { RECONCILE_JOB } from './commands/reconcile-provider-status';
import { RUN_SCHEDULED_JOB, RunScheduledNotifications } from './commands/run-scheduled-notifications';
import { SEND_DIGESTS_JOB, SendDigest } from './commands/send-digest';

export type { JobDeclaration };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: DELIVER_MESSAGES_JOB, cron: '* * * * *', kind: 'workflow', maxRuntimeSeconds: 55, isCommitmentCritical: true, environmentScope: 'all', command: PeekDeliveryQueue, input: () => ({}) }),
  defineJob({ jobName: DELIVER_WEBHOOKS_JOB, cron: '* * * * *', kind: 'workflow', maxRuntimeSeconds: 55, isCommitmentCritical: false, environmentScope: 'all', command: PeekDeliveryQueue, input: () => ({}) }),
  defineJob({ jobName: RECONCILE_JOB, cron: '17 * * * *', kind: 'workflow', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'production', command: PeekDeliveryQueue, input: () => ({}) }),
  defineJob({ jobName: SWEEP_DEFERRED_JOB, cron: '* * * * *', kind: 'short', maxRuntimeSeconds: 30, isCommitmentCritical: true, environmentScope: 'all', command: SweepDeferred, input: () => ({}) }),
  defineJob({ jobName: RUN_SCHEDULED_JOB, cron: '*/5 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: RunScheduledNotifications, input: () => ({}) }),
  defineJob({ jobName: SEND_DIGESTS_JOB, cron: '5 * * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all', command: SendDigest, input: () => ({}) }),
  defineJob({ jobName: BUDGET_MONITOR_JOB, cron: '*/15 * * * *', kind: 'short', maxRuntimeSeconds: 30, isCommitmentCritical: true, environmentScope: 'all', command: MonitorSendBudget, input: () => ({}) }),
  defineJob({ jobName: RIGHTS_DELIVERY_WATCH_JOB, cron: '*/10 * * * *', kind: 'short', maxRuntimeSeconds: 30, isCommitmentCritical: true, environmentScope: 'all', command: WatchRightsDelivery, input: () => ({}) }),
  defineJob({ jobName: LINT_DRIFT_JOB, cron: '23 3 * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all', command: CheckLintDrift, input: () => ({}) }),
  defineJob({ jobName: SYNC_CATALOGUE_JOB, cron: '11 4 * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all', command: SyncCatalogue, input: () => ({ apply: true }) }),
  defineJob({ jobName: EXPIRE_REPLY_ROUTES_JOB, cron: '41 2 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: ExpireReplyRoutes, input: () => ({}) }),
];
