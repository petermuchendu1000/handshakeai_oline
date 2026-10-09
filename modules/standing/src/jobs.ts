/**
 * Standing's scheduled jobs (18 §7, ADR-0020, 26 §4.4 item 2): each is a `platform.schedules` row synced at release
 * and dispatched by the one-minute cron; `/api/jobs/<job>` runs the job's command as `systemActor(<jobName>)`.
 * Only jobs whose command exists are declared here.
 */
import type { AnyCommandDefinition } from '@pantheons/kernel';

export interface JobDeclaration {
  readonly jobName: `${string}.${string}`;
  /** UTC cron. */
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

export const jobs: readonly JobDeclaration[] = [];
