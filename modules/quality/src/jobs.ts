/**
 * Quality's scheduled jobs (16 §7; ADR-0003, ADR-0020). Each is a `platform.schedules` row dispatched through
 * `POST /api/jobs/<jobName>`, which runs the command as `systemActor(jobName)`. Event-triggered entries of §7
 * (`recalculate_after_gold_change`, `time_anomaly_check`, event-driven `compute_agreement`) run as subscribers.
 * The daily and weekly agreement runs are separate schedule rows of the same command (one job name per row).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import {
  ComputeCohortFairness,
  ComputeScheduledAgreement,
  DetectGoldDisputes,
  ExpireChallengeDrafts,
  ReleaseStaleReviews,
  ScanRefereeCalibration,
  ScheduleCeiling,
  VerifyObservationProjection,
  WatchLabIssueResponses,
} from './commands/job-commands';

const short = { kind: 'short' as const, maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...short, jobName: 'quality.release_stale_reviews', cron: '*/15 * * * *', command: ReleaseStaleReviews, input: () => ({ batchSize: 200 }) }),
  // C10: a draft challenge never outlives its window silently.
  defineJob({ ...short, jobName: 'quality.expire_challenge_drafts', cron: '5 * * * *', isCommitmentCritical: true, command: ExpireChallengeDrafts, input: () => ({ batchSize: 200 }) }),
  defineJob({ ...short, jobName: 'quality.compute_agreement_daily', cron: '20 2 * * *', maxRuntimeSeconds: 300, command: ComputeScheduledAgreement, input: () => ({ cadence: 'daily' as const }) }),
  defineJob({ ...short, jobName: 'quality.compute_agreement_weekly', cron: '10 3 * * 1', maxRuntimeSeconds: 300, command: ComputeScheduledAgreement, input: () => ({ cadence: 'weekly' as const }) }),
  defineJob({ ...short, jobName: 'quality.detect_gold_disputes', cron: '40 3 * * *', maxRuntimeSeconds: 300, command: DetectGoldDisputes, input: () => ({ limit: 2000 }) }),
  defineJob({ ...short, jobName: 'quality.scan_referee_calibration', cron: '5 4 * * *', maxRuntimeSeconds: 300, command: ScanRefereeCalibration, input: () => ({ limit: 2000 }) }),
  defineJob({ ...short, jobName: 'quality.schedule_ceiling', cron: '25 4 * * *', command: ScheduleCeiling, input: () => ({}) }),
  defineJob({ ...short, jobName: 'quality.cohort_fairness', cron: '40 3 * * 1', maxRuntimeSeconds: 300, command: ComputeCohortFairness, input: () => ({}) }),
  defineJob({ ...short, jobName: 'quality.lab_issue_response_watch', cron: '15 * * * *', command: WatchLabIssueResponses, input: () => ({}) }),
  defineJob({ ...short, jobName: 'quality.verify_observation_projection', cron: '0 5 * * 0', command: VerifyObservationProjection, input: () => ({}) }),
];

export type { JobDeclaration };
