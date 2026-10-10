/**
 * 24's scheduled jobs (24 §7, ADR-0020): each becomes a `platform.schedules` row and is dispatched through
 * `POST /api/jobs/<job>`, running the command as `systemActor(<jobName>)`. Daily jobs use jittered minutes (R-141).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { AutoResolveWaiting, CheckAiSpend, RebuildAdvocateCurrent, ReconcileTicketClocks } from './commands/consumers';
import { SyncContactRoutes, SYNC_ROUTES_JOB } from './commands/sync-routes';

export type { JobDeclaration };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: SYNC_ROUTES_JOB, cron: '7 4 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: SyncContactRoutes, input: () => ({}) }),
  defineJob({ jobName: 'support.auto_resolve_waiting', cron: '17 * * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all', command: AutoResolveWaiting, input: () => ({}) }),
  defineJob({ jobName: 'support.reconcile_ticket_clocks', cron: '27 * * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all', command: ReconcileTicketClocks, input: () => ({}) }),
  defineJob({ jobName: 'support.ai_spend_check', cron: '50 23 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'production', command: CheckAiSpend, input: () => ({}) }),
  defineJob({ jobName: 'support.rebuild_advocate_current', cron: '30 3 * * 0', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all', command: RebuildAdvocateCurrent, input: () => ({}) }),
];
