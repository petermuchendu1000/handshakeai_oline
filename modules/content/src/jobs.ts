/**
 * 23's scheduled jobs (23 §7): each becomes a `platform.schedules` row dispatched through `POST /api/jobs/<job>`
 * and run as `systemActor(<jobName>)`. Cron times are UTC, as 23 §7 states them.
 *
 * `content.sync_release` and `content.preflight` are not cron jobs: the first is the post-deploy hook
 * (`SyncContentRelease`), the second a read-only endpoint CI calls per pull request. `content.reindex_search` has
 * nothing to do (`search_tsv` is a generated column) beyond the weekly trigram statistics refresh, which is a
 * `pg_cron` job in the database, not an application job.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { ApplyEffectiveLegalVersions } from './commands/legal';
import { ExpireConsents } from './commands/consents';
import { PublishScheduledDocuments } from './commands/documents';
import { WatchDocumentRequestSla } from './commands/diligence';
import { WatchPressAcknowledgements } from './commands/press';
import { RaiseReviewDueTasks, ReconcileGates, WatchConsentWithdrawals } from './commands/engagement';

export type { JobDeclaration };

export const CONTENT_JOBS = {
  publishScheduled: 'content.publish_scheduled',
  legalEffective: 'content.legal_effective',
  reconcileGates: 'content.reconcile_gates',
  reviewDue: 'content.review_due',
  expireConsents: 'content.expire_consents',
  withdrawalWatch: 'content.withdrawal_watch',
  documentRequestSla: 'content.document_request_sla',
  pressAckWatch: 'content.press_ack_watch',
} as const;

export const jobs: readonly JobDeclaration[] = [
  defineJob({
    jobName: CONTENT_JOBS.publishScheduled, cron: '*/10 * * * *', kind: 'short', maxRuntimeSeconds: 120,
    isCommitmentCritical: false, environmentScope: 'all', command: PublishScheduledDocuments, input: () => ({}),
  }),
  // 23 §7 gives this in the contracting entity's zone through CRON_TZ; UTC 00:05 is the conservative equivalent
  // until 26's scheduler supports CRON_TZ (reported).
  defineJob({
    jobName: CONTENT_JOBS.legalEffective, cron: '5 0 * * *', kind: 'short', maxRuntimeSeconds: 120,
    isCommitmentCritical: true, environmentScope: 'all', command: ApplyEffectiveLegalVersions, input: () => ({}),
  }),
  defineJob({
    jobName: CONTENT_JOBS.reconcileGates, cron: '30 2 * * *', kind: 'short', maxRuntimeSeconds: 300,
    isCommitmentCritical: true, environmentScope: 'all', command: ReconcileGates, input: () => ({}),
  }),
  defineJob({
    jobName: CONTENT_JOBS.reviewDue, cron: '0 7 * * 1', kind: 'short', maxRuntimeSeconds: 120,
    isCommitmentCritical: false, environmentScope: 'all', command: RaiseReviewDueTasks, input: () => ({}),
  }),
  defineJob({
    jobName: CONTENT_JOBS.expireConsents, cron: '15 3 * * *', kind: 'short', maxRuntimeSeconds: 300,
    isCommitmentCritical: true, environmentScope: 'all', command: ExpireConsents, input: () => ({}),
  }),
  defineJob({
    jobName: CONTENT_JOBS.withdrawalWatch, cron: '0 * * * *', kind: 'short', maxRuntimeSeconds: 120,
    isCommitmentCritical: true, environmentScope: 'all', command: WatchConsentWithdrawals, input: () => ({}),
  }),
  defineJob({
    jobName: CONTENT_JOBS.documentRequestSla, cron: '0 * * * *', kind: 'short', maxRuntimeSeconds: 120,
    isCommitmentCritical: false, environmentScope: 'all', command: WatchDocumentRequestSla, input: () => ({}),
  }),
  defineJob({
    jobName: CONTENT_JOBS.pressAckWatch, cron: '0 * * * *', kind: 'short', maxRuntimeSeconds: 120,
    isCommitmentCritical: false, environmentScope: 'all', command: WatchPressAcknowledgements, input: () => ({}),
  }),
];
