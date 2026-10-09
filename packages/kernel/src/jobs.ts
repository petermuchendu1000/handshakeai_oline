/**
 * Scheduled jobs (00 §6, ADR-0020, 26 §4.4 item 2). A module's `jobs.ts` exports `JobDeclaration[]`; each
 * becomes a `platform.schedules` row synced at release and is dispatched by the one-minute cron through
 * `POST /api/jobs/<jobName>`, which runs `command` as `systemActor(jobName)` with `input(run)`.
 */
import type { z } from 'zod';
import type { AnyCommandDefinition, CommandDefinition } from './command';
import type { SchemaName } from './schemas';

export interface JobRun {
  readonly runId: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface JobDeclaration {
  /** `<schema>.<verb_noun>`; equals the system actor's `job`, so the command can `isSystem(actor, jobName)`. */
  readonly jobName: `${SchemaName}.${string}`;
  /** UTC cron; daily jobs use jittered minutes (R-141). */
  readonly cron: string;
  /** `short` runs inside one request (`maxRuntimeSeconds` ≤ the platform limit); `workflow` is a Workflow. */
  readonly kind: 'short' | 'workflow';
  readonly maxRuntimeSeconds: number;
  readonly isCommitmentCritical: boolean;
  readonly environmentScope: 'production' | 'all';
  /** The command the job runs as `systemActor(jobName)`. */
  readonly command: AnyCommandDefinition;
  /** Input for one run (the command validates it with its own schema). */
  readonly input: (run: JobRun) => unknown;
}

/**
 * Declares a job with the input typed against its command, so `jobs.ts` needs no casts:
 *   export const jobs = [defineJob({ jobName: 'iam.expire_grants', cron: '*\/5 * * * *', …, command: ExpireGrants, input: () => ({}) })];
 */
export function defineJob<TIn extends z.ZodType, TOut>(
  spec: Omit<JobDeclaration, 'command' | 'input'> & {
    readonly command: CommandDefinition<string, TIn, TOut>;
    readonly input: (run: JobRun) => z.input<TIn>;
  },
): JobDeclaration {
  if (!spec.jobName.startsWith(`${spec.command.module}.`)) {
    throw new Error(`${spec.jobName}: a job runs a command of its own module (${spec.command.name})`);
  }
  if (!Number.isInteger(spec.maxRuntimeSeconds) || spec.maxRuntimeSeconds <= 0) {
    throw new Error(`${spec.jobName}: maxRuntimeSeconds must be a positive integer`);
  }
  return spec as unknown as JobDeclaration;
}
