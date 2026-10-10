/**
 * Module 13's scheduled jobs (13 §7; ADR-0020; R-141 jittered minutes for daily jobs). Each runs its command as
 * `systemActor(jobName)` through `POST /api/jobs/<job>`. Provider-calling jobs (SOW PDF, Stripe invoice and customer
 * sync, reconciliation, Documenso envelopes) are flows in `providerJobs`: the jobs route runs only DB commands today
 * (the kernel `JobDeclaration` has no flow slot; reported, as profile did).
 * Not built (reported): `labs.schedule_content_deletion` and `labs.expire_stale_leads` hand rows to
 * `platform.ExecuteRetention`, which needs 26's retention-target registration for labs tables first.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { CLOSE_DUE_ENGAGEMENTS_JOB, CloseEngagement } from './commands/close-engagement';
import { MAKE_RELEASE_EFFECTIVE_JOB, MakeReleaseEffective } from './commands/make-release-effective';
import { MARK_OVERDUE_INVOICES_JOB, MarkInvoiceOverdue } from './commands/mark-invoice-overdue';
import { PREPARE_INVOICE_DRAFTS_JOB, PrepareInvoiceDraft } from './commands/prepare-invoice-draft';
import { ARCHIVE_LISTINGS_JOB, ArchiveClosedListings, FlagPauseDeadlines, PAUSE_DEADLINE_JOB } from './commands/system-consumers';
import { reconcileProviderInvoices, renderSowPdfs, syncBillingCustomers, syncInvoicesToProvider, type LabsRuntime } from './flows/provider-sync';

const short = { kind: 'short' as const, maxRuntimeSeconds: 120, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: MAKE_RELEASE_EFFECTIVE_JOB, cron: '*/5 * * * *', ...short, isCommitmentCritical: true, command: MakeReleaseEffective, input: () => ({ batchSize: 50 }) }),
  defineJob({ jobName: PAUSE_DEADLINE_JOB, cron: '0 * * * *', ...short, isCommitmentCritical: true, command: FlagPauseDeadlines, input: () => ({ batchSize: 100 }) }),
  defineJob({ jobName: CLOSE_DUE_ENGAGEMENTS_JOB, cron: '15 0 * * *', ...short, isCommitmentCritical: false, command: CloseEngagement, input: () => ({ closeReason: 'closes_on_reached' as const, batchSize: 200 }) }),
  defineJob({ jobName: ARCHIVE_LISTINGS_JOB, cron: '30 1 * * *', ...short, isCommitmentCritical: false, command: ArchiveClosedListings, input: () => ({ batchSize: 200 }) }),
  defineJob({ jobName: PREPARE_INVOICE_DRAFTS_JOB, cron: '0 6 1 * *', ...short, maxRuntimeSeconds: 300, isCommitmentCritical: false, command: PrepareInvoiceDraft, input: () => ({}) }),
  defineJob({ jobName: MARK_OVERDUE_INVOICES_JOB, cron: '0 7 * * *', ...short, isCommitmentCritical: false, command: MarkInvoiceOverdue, input: () => ({ batchSize: 200 }) }),
];

/** Provider-calling job bodies (flows), keyed by job name; each returns its run summary. */
export const providerJobs: Readonly<Record<string, { cron: string; environmentScope: 'all' | 'production'; run: (rt: LabsRuntime, correlationId: string) => Promise<unknown> }>> = {
  'labs.render_sow_pdf': { cron: '*/5 * * * *', environmentScope: 'all', run: (rt, c) => renderSowPdfs(rt, c) },
  'labs.sync_invoice_to_provider': { cron: '*/10 * * * *', environmentScope: 'production', run: (rt, c) => syncInvoicesToProvider(rt, c) },
  'labs.sync_billing_customer': { cron: '*/10 * * * *', environmentScope: 'production', run: (rt, c) => syncBillingCustomers(rt, c) },
  'labs.reconcile_provider_invoices': { cron: '0 8 * * *', environmentScope: 'production', run: (rt, c) => reconcileProviderInvoices(rt, c) },
};
