/**
 * Work's scheduled jobs (15 §7; ADR-0020, 26 §4.4 item 2). Each becomes a `platform.schedules` row synced at release
 * and is dispatched through `POST /api/jobs/<jobName>`, which runs the command as `systemActor(jobName)`. Event-driven
 * work (`work.credit_outage_time`, imports) runs through the subscribers and the import flow; daily jobs use the
 * jittered minutes the document gives.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { SyncBriefTypeRegistry } from './commands/catalogue';
import { CloseStaleCountingIntervals, ReturnExpiredReservation, WarnReservationExpiry } from './commands/lifecycle';
import { EstimateAccuracyAlert, ExpireProblemReportSlas, PurgeExpiredDrafts, RebuildEligibility, ReconcileWorkLog, RefreshBriefQueueCounts } from './commands/maintenance';

const short = { kind: 'short' as const, maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  // C1: a lapsed reservation goes back to the queue with its time paid.
  defineJob({ ...short, jobName: 'work.return_expired_reservations', cron: '* * * * *', isCommitmentCritical: true, command: ReturnExpiredReservation, input: () => ({ batchSize: 100 }) }),
  defineJob({ ...short, jobName: 'work.warn_reservation_expiry', cron: '* * * * *', command: WarnReservationExpiry, input: () => ({}) }),
  defineJob({ ...short, jobName: 'work.close_stale_counting_intervals', cron: '*/2 * * * *', command: CloseStaleCountingIntervals, input: () => ({ batchSize: 200 }) }),
  defineJob({ ...short, jobName: 'work.refresh_brief_queue_counts', cron: '*/5 * * * *', command: RefreshBriefQueueCounts, input: (run) => ({ engagementId: (run.payload['engagement_id'] as string | undefined) ?? null, limit: 1000 }) }),
  // I6 / AP11: a mismatch blocks 17's pay-run approval.
  defineJob({ ...short, jobName: 'work.reconcile_work_log', cron: '15 2 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: true, command: ReconcileWorkLog, input: () => ({ days: 2, limit: 5000 }) }),
  defineJob({ ...short, jobName: 'work.purge_expired_drafts', cron: '30 3 * * *', command: PurgeExpiredDrafts, input: () => ({}) }),
  defineJob({ ...short, jobName: 'work.rebuild_eligibility', cron: '0 4 * * 0', maxRuntimeSeconds: 300, command: RebuildEligibility, input: () => ({ limit: 5000 }) }),
  // Release-driven (R-143: `platform.release_preflight` runs it with dry_run, `platform.release_sync` applies it);
  // the schedule row exists only so the job door accepts it, and a run is idempotent.
  defineJob({ ...short, jobName: 'work.sync_brief_type_registry', cron: '0 0 1 1 *', command: SyncBriefTypeRegistry, input: (run) => ({ release: String(run.payload['release'] ?? 'manual'), dryRun: run.payload['dry_run'] === true }) }),
  defineJob({ ...short, jobName: 'work.expire_problem_report_slas', cron: '*/15 * * * *', command: ExpireProblemReportSlas, input: () => ({}) }),
  defineJob({ ...short, jobName: 'work.estimate_accuracy_alert', cron: '0 6 * * *', command: EstimateAccuracyAlert, input: () => ({}) }),
];

export type { JobDeclaration };
