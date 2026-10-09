/**
 * IAM's scheduled jobs (10 §7, ADR-0020, 26 §4.4 item 2): each is a `platform.schedules` row synced at release
 * and dispatched by the one minute cron; the `/api/jobs/<job>` handler resolves actor `system` with
 * `job = <jobName>` and runs the job's command. Only jobs whose command exists are declared here.
 */
import type { AnyCommandDefinition } from '@pantheons/kernel';
import { EXPIRE_GRANTS_JOB, ExpireGrants } from './commands/expire-grants';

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

export const jobs: readonly JobDeclaration[] = [
  {
    jobName: EXPIRE_GRANTS_JOB,
    cron: '*/5 * * * *',
    kind: 'short',
    maxRuntimeSeconds: 60,
    isCommitmentCritical: false,
    environmentScope: 'all',
    command: ExpireGrants as unknown as AnyCommandDefinition,
    input: () => ({}),
  },
];
