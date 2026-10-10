/**
 * Module 25's scheduled jobs (25 §7, ADR-0020): each becomes a `platform.schedules` row dispatched through
 * `POST /api/jobs/<job>`, which runs the command as `systemActor(<jobName>)`. Cron times are UTC from 25 §7.
 * `ops.list_enforcement_tests` and `ops.record_enforcement_tests` are CI endpoints (called with CI_JOB_TOKEN_SECRET),
 * not scheduled, so they carry no schedule row; the account-deletion eraser runs from its event (subscribers.ts).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { EvaluateBatchRules, NoPenaltyAudit, ProjectReportRateAlert, ReconcileExposure, RunControlProbes, SignalTriageAgeing } from './commands/jobs';
import { ComputeRulePrecision, DrawWeeklyDecisionSample } from './commands/jobs';
import { RebuildQueueItems } from './commands/queues';
import { RecomputeClaimability } from './commands/register';

export type { JobDeclaration };

const short = { kind: 'short' as const, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...short, jobName: 'ops.evaluate_batch_rules', cron: '7 * * * *', maxRuntimeSeconds: 120, isCommitmentCritical: false, command: EvaluateBatchRules, input: () => ({}) }),
  defineJob({ ...short, jobName: 'ops.reconcile_exposure', cron: '17 3 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: false, command: ReconcileExposure, input: () => ({ sinceDays: 8 }) }),
  defineJob({ ...short, jobName: 'ops.rebuild_queue_items', cron: '27 2 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: false, command: RebuildQueueItems, input: () => ({}) }),
  defineJob({ ...short, jobName: 'ops.recompute_claimability', cron: '37 4 * * *', maxRuntimeSeconds: 120, isCommitmentCritical: true, command: RecomputeClaimability, input: () => ({ cause: 'ops.recompute_claimability' }) }),
  defineJob({ ...short, jobName: 'ops.run_control_probes', cron: '47 1 * * *', maxRuntimeSeconds: 120, isCommitmentCritical: true, command: RunControlProbes, input: (run) => ({ commitSha: typeof run.payload['commit_sha'] === 'string' ? (run.payload['commit_sha'] as string) : '0000000000000000000000000000000000000000', environment: 'production' as const, jobRunId: run.runId }) }),
  defineJob({ ...short, jobName: 'ops.compute_rule_precision', cron: '57 5 * * 1', maxRuntimeSeconds: 120, isCommitmentCritical: false, command: ComputeRulePrecision, input: () => ({}) }),
  defineJob({ ...short, jobName: 'ops.draw_weekly_decision_sample', cron: '3 6 * * 1', maxRuntimeSeconds: 60, isCommitmentCritical: false, command: DrawWeeklyDecisionSample, input: () => ({}) }),
  defineJob({ ...short, jobName: 'ops.no_penalty_audit', cron: '13 6 2 1,4,7,10 *', maxRuntimeSeconds: 300, isCommitmentCritical: false, command: NoPenaltyAudit, input: () => ({}) }),
  defineJob({ ...short, jobName: 'ops.signal_triage_ageing', cron: '23 * * * *', maxRuntimeSeconds: 60, isCommitmentCritical: false, command: SignalTriageAgeing, input: () => ({}) }),
  defineJob({ ...short, jobName: 'ops.project_report_rate_alert', cron: '33 7 * * *', maxRuntimeSeconds: 120, isCommitmentCritical: false, command: ProjectReportRateAlert, input: () => ({}) }),
];
