/**
 * Staffing's scheduled jobs (14 §7, ADR-0020, R-140): each a `platform.schedules` row dispatched by the one platform
 * cron to `/api/jobs/<job>`, running its command as `systemActor(<job>)`. Not declared (reported):
 * `staffing.refresh_candidate_features` is event-driven (the subscribers); `staffing.remind_offer_expiry` is
 * scheduled by 22 from `staffing.offer.sent` (22 §5.4, a second sender would double-send); `staffing.countersign_documents`
 * waits for the company signatory to be named; `staffing.check_client_pauses` is retired (R-052).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { ISSUE_ENDING_NOTICES_JOB } from './domain/endings';
import { CloseForecastWeeks } from './commands/close-forecast-weeks';
import { ComputeDemandForecasts } from './commands/compute-demand-forecasts';
import { ComputeOfferParity } from './commands/compute-offer-parity';
import { ComputeOverrideRates } from './commands/compute-override-rates';
import { ComputeScheduledMatches } from './commands/compute-scheduled-matches';
import { DrainWaitlistNotifications } from './commands/drain-waitlist-notifications';
import { EndPlacements } from './commands/end-placements';
import { ExpireOffers } from './commands/expire-offers';
import { ExpireReferralAttributions } from './commands/expire-referral-attributions';
import { IssuePlannedEndNotices } from './commands/issue-planned-end-notices';
import { MarkReadyOnStartDate } from './commands/mark-ready-on-start-date';
import { PublishExpectedWaits } from './commands/publish-expected-waits';
import { PurgeUnconfirmedWaitlist } from './commands/purge-unconfirmed-waitlist';
import { RebuildCandidateFeatures } from './commands/rebuild-candidate-features';
import { RemindUnacknowledgedNotices } from './commands/remind-unacknowledged-notices';
import { ReorderWaitlist } from './commands/reorder-waitlist';
import { RunEndingNoticeBatches } from './commands/run-ending-notice-batches';

const base = { kind: 'short' as const, maxRuntimeSeconds: 120, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...base, jobName: 'staffing.rebuild_candidate_features', cron: '15 2 * * *', isCommitmentCritical: false, command: RebuildCandidateFeatures, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.compute_demand_forecasts', cron: '10 3 * * *', isCommitmentCritical: true, command: ComputeDemandForecasts, input: (run) => ({ runId: run.runId }) }),
  defineJob({ ...base, jobName: 'staffing.publish_expected_waits', cron: '40 3 * * *', isCommitmentCritical: true, command: PublishExpectedWaits, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.close_forecast_weeks', cron: '5 0 * * 1', isCommitmentCritical: false, command: CloseForecastWeeks, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.compute_matches', cron: '30 4 * * *', isCommitmentCritical: false, command: ComputeScheduledMatches, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.expire_offers', cron: '*/15 * * * *', isCommitmentCritical: false, command: ExpireOffers, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.mark_ready_on_start_date', cron: '5 * * * *', isCommitmentCritical: false, command: MarkReadyOnStartDate, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.issue_planned_end_notices', cron: '20 * * * *', isCommitmentCritical: true, command: IssuePlannedEndNotices, input: () => ({}) }),
  /**
   * A Workflow, not a command: `RunEndingNoticeBatches` names the work but does all of it in ONE transaction,
   * while 14 §7 asks for "one step per notice in its own transaction (§4.10)". The flow that keeps that promise is
   * `workflows['staffing.issue_ending_notices']` (`runIssueEndingNotices`, flows/ending-notices.ts); the command
   * stays as the declaration's step-by-name for the door that runs a single command. Cron, budget and criticality
   * are unchanged.
   */
  defineJob({ ...base, kind: 'workflow', jobName: ISSUE_ENDING_NOTICES_JOB, cron: '*/10 * * * *', isCommitmentCritical: true, command: RunEndingNoticeBatches, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.end_placements', cron: '25 * * * *', isCommitmentCritical: true, command: EndPlacements, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.remind_unacknowledged_notices', cron: '0 9 * * *', isCommitmentCritical: false, command: RemindUnacknowledgedNotices, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.notify_waitlist', cron: '50 7 * * *', isCommitmentCritical: false, command: DrainWaitlistNotifications, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.purge_unconfirmed_waitlist', cron: '35 1 * * *', isCommitmentCritical: false, command: PurgeUnconfirmedWaitlist, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.expire_referral_attributions', cron: '45 1 * * *', isCommitmentCritical: false, command: ExpireReferralAttributions, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.compute_offer_parity', cron: '20 4 * * 1', isCommitmentCritical: false, command: ComputeOfferParity, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.compute_override_rates', cron: '25 4 * * 1', isCommitmentCritical: false, command: ComputeOverrideRates, input: () => ({}) }),
  defineJob({ ...base, jobName: 'staffing.reorder_waitlist', cron: '45 3 * * *', isCommitmentCritical: false, command: ReorderWaitlist, input: () => ({}) }),
];
