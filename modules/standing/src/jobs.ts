/**
 * Standing's scheduled jobs (18 §7, 31 §9.2, ADR-0020): each becomes a `platform.schedules` row and is dispatched
 * through `POST /api/jobs/<job>`, which runs the command as `systemActor(<jobName>)`. Only jobs whose command exists
 * are declared here. Daily jobs use jittered minutes where the documents give none (R-141).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { RequestChainAnchors, ANCHOR_CHAIN_DAY_JOB } from './commands/request-chain-anchors';
import { SEAL_CHAIN_DAY_JOB, SealChainDay } from './commands/seal-chain-day';
import { VERIFY_CHAIN_FULL_JOB, VERIFY_CHAIN_JOB, VerifyChain } from './commands/verify-chain';
import { OPEN_DEFAULT_REVIEWS_JOB, OpenDefaultReview } from './commands/open-default-review';
import { REMIND_RESPONSE_WINDOW_JOB, RemindResponseWindow } from './commands/remind-response-window';
import { ESCALATE_UNASSIGNED_JOB, EscalateAppeal } from './commands/escalate-appeals';
import { WATCH_REMEDIES_JOB, WatchRemedies } from './commands/watch-remedies';
import { RESTRICTION_REVIEW_DUE_JOB, RestrictionReviewDue } from './commands/restriction-review-due';
import { REBUILD_STATUSES_JOB, RecomputeStandingStatus } from './commands/recompute-standing-status';
import { EXPIRE_APPEAL_DRAFTS_JOB, ExpireAppealDrafts } from './commands/expire-appeal-drafts';

export type { JobDeclaration };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: SEAL_CHAIN_DAY_JOB, cron: '15 0 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: SealChainDay, input: () => ({}) }),
  /**
   * A Workflow (provider calls between transactions): the door runs step 1 (RequestChainAnchors) as the job's
   * command; the whole flow is `workflows['standing.anchor_chain_day']` (`runChainAnchoring`), which the jobs Worker
   * runs once Workflows are wired (reported). Every 6 h it also upgrades pending OTS proofs (31 §6.4). [decided in
   * build: cron 00:35 and every 6 h, after the 00:15 seal]
   */
  defineJob({ jobName: ANCHOR_CHAIN_DAY_JOB, cron: '35 0,6,12,18 * * *', kind: 'workflow', maxRuntimeSeconds: 300, isCommitmentCritical: true, environmentScope: 'production', command: RequestChainAnchors, input: () => ({}) }),
  defineJob({ jobName: VERIFY_CHAIN_JOB, cron: '30 2 * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: true, environmentScope: 'all', command: VerifyChain, input: () => ({ mode: 'daily' as const }) }),
  /** 31 §6.5 weekly full verification; a second job name because one declaration carries one schedule. */
  // 18 §7 case jobs (crons as the document states them).
  defineJob({ jobName: OPEN_DEFAULT_REVIEWS_JOB, cron: '*/15 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: OpenDefaultReview, input: () => ({}) }),
  defineJob({ jobName: REMIND_RESPONSE_WINDOW_JOB, cron: '0 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: RemindResponseWindow, input: () => ({}) }),
  defineJob({ jobName: ESCALATE_UNASSIGNED_JOB, cron: '*/15 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: EscalateAppeal, input: () => ({}) }),
  defineJob({ jobName: WATCH_REMEDIES_JOB, cron: '0 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: WatchRemedies, input: () => ({}) }),
  defineJob({ jobName: RESTRICTION_REVIEW_DUE_JOB, cron: '0 7 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: true, environmentScope: 'all', command: RestrictionReviewDue, input: () => ({}) }),
  defineJob({ jobName: REBUILD_STATUSES_JOB, cron: '0 3 * * *', kind: 'short', maxRuntimeSeconds: 300, isCommitmentCritical: false, environmentScope: 'all', command: RecomputeStandingStatus, input: () => ({}) }),
  defineJob({ jobName: EXPIRE_APPEAL_DRAFTS_JOB, cron: '0 4 * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: ExpireAppealDrafts, input: () => ({}) }),
  defineJob({ jobName: VERIFY_CHAIN_FULL_JOB, cron: '30 3 * * 0', kind: 'short', maxRuntimeSeconds: 600, isCommitmentCritical: true, environmentScope: 'all', command: VerifyChain, input: () => ({ mode: 'full' as const }) }),
];
