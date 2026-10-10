/**
 * Module 26's jobs (26 §7, 31 §9.2). Every one runs through the minute dispatcher over `platform.schedules` as
 * actor `system`; the door is `POST /api/jobs/<job>` (37 §7). ★ in 26 §7 marks commitment-critical jobs: two
 * people to disable, and watched by the composite heartbeat H3 through `grace_seconds`.
 *
 * Not declared here, because they are not dispatcher jobs: `platform.dispatch_due_jobs` and
 * `platform.relay_outbox` (the Worker's own cron and after-commit nudge), the queue consumers
 * `platform.deliver_event`, `platform.mark_consumer_dead` and `platform.process_webhook`, the `pg_cron`
 * functions `platform.create_audit_partitions` and `platform.purge_ephemeral`, and the CI-token endpoints
 * (`release_preflight`, `release_sync`, `deploy_guard`, `record_restore_drill`, `issue_backup_urls`).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { CheckCalendarCoverage, SweepClocks } from './commands/clocks';
import { ExpireChangeProposals } from './commands/config';
import { ExpireAbandonedUploads } from './commands/files';
import { ExecuteRetention } from './commands/retention';
import { ForwardAnalytics } from './commands/search-analytics';
import { RefreshTenantSecurityProfile, SweepMaintenance } from './commands/status';
import { CheckCriticalSchedules, EvaluateSlos, RollupAuditDaily, RollupNoopJobRuns, SweepStuckJobRuns } from './commands/ops-tooling';

export const jobs: readonly JobDeclaration[] = [
  // ★ commitment-critical: the clock sweep is what makes every SLA promise mechanical (26 §7, C4).
  defineJob({
    jobName: 'platform.sweep_clocks',
    cron: '*/5 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 120,
    isCommitmentCritical: true,
    environmentScope: 'all',
    command: SweepClocks,
    input: () => ({}),
  }),
  // ★ the composite heartbeat's own check (ADR-0030).
  defineJob({
    jobName: 'platform.check_critical_schedules',
    cron: '*/5 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 60,
    isCommitmentCritical: true,
    environmentScope: 'production',
    command: CheckCriticalSchedules,
    input: () => ({}),
  }),
  // ★ C15: due data is deleted within platform.retention_max_lag_days.
  defineJob({
    jobName: 'platform.execute_retention',
    cron: '17 2 * * *',
    // 26 §7 runs this as `ExecuteRetentionWorkflow`: a durable Workflow, one step per (policy, target) batch.
    kind: 'workflow',
    maxRuntimeSeconds: 900,
    isCommitmentCritical: true,
    environmentScope: 'all',
    command: ExecuteRetention,
    input: () => ({ maxBatches: 50 }),
  }),
  defineJob({
    jobName: 'platform.expire_abandoned_uploads',
    cron: '23 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 60,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: ExpireAbandonedUploads,
    input: () => ({ batchSize: 200 }),
  }),
  defineJob({
    jobName: 'platform.sweep_stuck_job_runs',
    cron: '*/5 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 60,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: SweepStuckJobRuns,
    input: () => ({}),
  }),
  defineJob({
    jobName: 'platform.sweep_maintenance',
    cron: '* * * * *',
    kind: 'short',
    maxRuntimeSeconds: 30,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: SweepMaintenance,
    input: () => ({}),
  }),
  defineJob({
    jobName: 'platform.expire_change_proposals',
    cron: '13 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 60,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: ExpireChangeProposals,
    input: () => ({}),
  }),
  defineJob({
    jobName: 'platform.forward_analytics',
    cron: '*/5 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 120,
    isCommitmentCritical: false,
    environmentScope: 'production',
    command: ForwardAnalytics,
    input: () => ({ markForwardedIds: [], claimBatch: true }),
  }),
  defineJob({
    jobName: 'platform.rollup_audit_daily',
    cron: '11 0 * * *',
    kind: 'short',
    maxRuntimeSeconds: 300,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: RollupAuditDaily,
    input: () => ({}),
  }),
  defineJob({
    jobName: 'platform.rollup_noop_job_runs',
    cron: '43 0 * * *',
    kind: 'short',
    maxRuntimeSeconds: 300,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: RollupNoopJobRuns,
    input: () => ({ olderThanDays: 7 }),
  }),
  defineJob({
    jobName: 'platform.refresh_tenant_security_profiles',
    cron: '29 1 * * *',
    kind: 'short',
    maxRuntimeSeconds: 300,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: RefreshTenantSecurityProfile,
    input: () => ({ labOrgId: null }),
  }),
  defineJob({
    jobName: 'platform.evaluate_slos',
    cron: '7 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 120,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: EvaluateSlos,
    input: () => ({}),
  }),
  // 1 November: a calendar with no holidays for next year makes every business-day clock in that year fail
  // closed, so the warning comes two months early (26 §7).
  defineJob({
    jobName: 'platform.check_calendar_coverage',
    cron: '7 9 1 11 *',
    kind: 'short',
    maxRuntimeSeconds: 60,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: CheckCalendarCoverage,
    input: () => ({}),
  }),
];
