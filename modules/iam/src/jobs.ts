/**
 * IAM's scheduled jobs (10 §7, ADR-0020, 26 §4.4 item 2): each is a `platform.schedules` row synced at release
 * and dispatched by the one minute cron; the `/api/jobs/<job>` handler resolves actor `system` with
 * `job = <jobName>` and runs the job's command. Only jobs whose command exists are declared here.
 *
 * `isCommitmentCritical` marks the jobs whose silence would break a promise rather than delay a convenience:
 * the closure executor and the erasure confirmation (C5, C15), and the data-export watcher (the 48-hour
 * promise). Those are the ones heartbeat H3 covers (33 §5).
 */
import type { AnyCommandDefinition } from '@pantheons/kernel';
import { runDataExportWorkflow, type DataExportWorkflowRuntime } from './flows/data-export';
import { inviteFirstAdmins } from './flows/lab-access';
import type { IamRuntime } from './flows/runtime';
import { ConfirmAccountErasures, ExecuteAccountDeletions, ReevaluateAccountClosures } from './commands/account-closure';
import { ExpireDataExportLinks } from './commands/data-export';
import { EXPIRE_GRANTS_JOB, ExpireGrants } from './commands/expire-grants';
import { ExpireAccessRequests, LapseUnconfirmedReviewItems, OpenQuarterlyAccessReview } from './commands/staff-access';
import { PurgeEphemeral } from './commands/purge-ephemeral';
import { ExpireApiKeys } from './commands/api-keys';
import { ExpireGuestMemberships, ExpireLabInvitations } from './commands/lab-members';

export interface JobDeclaration {
  readonly jobName: `${string}.${string}`;
  /** UTC cron; daily jobs use jittered minutes (R-141). */
  readonly cron: string;
  readonly kind: 'short' | 'workflow';
  readonly maxRuntimeSeconds: number;
  readonly isCommitmentCritical: boolean;
  readonly environmentScope: 'production' | 'all';
  /** The command the job runs as `systemActor(jobName)`. */
  readonly command: AnyCommandDefinition;
  /** Input for one run (commands validate it with their own schema). */
  readonly input: (run: { runId: string; payload: Readonly<Record<string, unknown>> }) => unknown;
}

const job = (
  jobName: `${string}.${string}`,
  cron: string,
  command: unknown,
  options: { readonly isCommitmentCritical?: boolean; readonly maxRuntimeSeconds?: number; readonly input?: () => unknown } = {},
): JobDeclaration => ({
  jobName,
  cron,
  kind: 'short',
  maxRuntimeSeconds: options.maxRuntimeSeconds ?? 60,
  isCommitmentCritical: options.isCommitmentCritical ?? false,
  environmentScope: 'all',
  command: command as AnyCommandDefinition,
  input: options.input ?? (() => ({})),
});

export const jobs: readonly JobDeclaration[] = [
  // Staff access (10 §7 rows 1, 3, 4, 5)
  job(EXPIRE_GRANTS_JOB, '*/5 * * * *', ExpireGrants),
  job('iam.open_quarterly_access_review', '52 8 1 1,4,7,10 *', OpenQuarterlyAccessReview, { maxRuntimeSeconds: 120 }),
  job('iam.lapse_unconfirmed_review_items', '11 6 * * *', LapseUnconfirmedReviewItems),
  job('iam.expire_access_requests', '7 * * * *', ExpireAccessRequests),

  // Account closure (10 §7; C5, C15 — the two jobs a commitment depends on)
  job('iam.reevaluate_account_closures', '21 5 * * *', ReevaluateAccountClosures, { isCommitmentCritical: true, maxRuntimeSeconds: 300 }),
  job('iam.execute_account_deletions', '25 * * * *', ExecuteAccountDeletions, { isCommitmentCritical: true, maxRuntimeSeconds: 300 }),
  job('iam.confirm_account_erasures', '*/15 * * * *', ConfirmAccountErasures, { isCommitmentCritical: true, maxRuntimeSeconds: 120 }),

  // Lab memberships and keys (10 §7). A guest whose access outlives its expiry is a C16 harm, so that job
  // is the one of the three that alerts on lag.
  job('iam.expire_invitations', '9 * * * *', ExpireLabInvitations),
  job('iam.expire_guest_memberships', '13 * * * *', ExpireGuestMemberships),
  job('iam.expire_api_keys', '*/5 * * * *', ExpireApiKeys),

  // Data export (10 §7)
  job('iam.expire_data_export_links', '35 * * * *', ExpireDataExportLinks),

  // Housekeeping (10 §7 `iam.purge_ephemeral`)
  job('iam.purge_ephemeral', '47 * * * *', PurgeEphemeral, { maxRuntimeSeconds: 120 }),
];

/**
 * Jobs that must run **outside** a transaction because they call a provider, in the shape the composition
 * root's job dispatcher already understands (`apps/web/src/server/job-dispatch.ts`; the precedent is 11, 13
 * and 17). A `JobDeclaration` carries a command, and a command environment has no `random`, `hasher` or
 * `email` — which is exactly why the first-admin invitation could not be made from a subscriber or an
 * ordinary job, and why a new lab was created with nobody able to get in.
 *
 * `acceptUrlBase` is the **app** host, not the labs host: an invitee who has never signed in cannot complete
 * a labs sign-in (`CompleteSignIn` refuses a host the person has no membership on, 10 §4.1 step 8), and the
 * membership they are being invited into is still `invited`. The app host lets anyone in, and the accept
 * page sends them on to the lab portal afterwards.
 */
export const providerJobs: Readonly<
  Record<string, { cron: string; environmentScope: 'all' | 'production'; run: (rt: IamRuntime, correlationId: string, options: { acceptUrlBase: string }) => Promise<unknown> }>
> = {
  'iam.invite_pending_first_admins': {
    cron: '19 * * * *',
    environmentScope: 'all',
    run: (rt, correlationId, options) => inviteFirstAdmins(rt, correlationId, { acceptUrlBase: options.acceptUrlBase }),
  },
};

/**
 * `DataExportWorkflow` (10 §7 `iam.data_export`), in the shape the jobs route's workflow runners take — the
 * same shape 22 and 26 use. It is a flow and not a `JobDeclaration` for the reason the whole file above gives:
 * it calls fifteen other modules' export queries and then writes an object to a bucket, and one transaction
 * across all of that would roll back the first step on the last exporter's failure.
 *
 * The runtime carries two things a command environment cannot: the bound exporter list (a flow may not import
 * another module's query descriptor, 00 §4) and the storage port that puts the archive in the bucket.
 */
export const workflows = {
  'iam.data_export': {
    cron: '*/10 * * * *',
    environmentScope: 'all' as const,
    isCommitmentCritical: true,
    run: (rt: DataExportWorkflowRuntime, correlationId: string) => runDataExportWorkflow(rt, correlationId),
  },
} as const;

export type IamWorkflowName = keyof typeof workflows;
