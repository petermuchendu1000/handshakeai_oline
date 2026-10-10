/**
 * Jobs Worker configuration schema (33 §4.3). Invalid configuration fails the tick or request
 * with a logged `config.invalid` rather than run half-configured.
 */
import { z } from 'zod';

export const ENVIRONMENTS = ['local', 'ci', 'preview', 'staging', 'production'] as const;

export const jobsEnvSchema = z.object({
  ENVIRONMENT: z.enum(ENVIRONMENTS),
  RELEASE_SHA: z.string().regex(/^(?:[0-9a-f]{7,40}|dev)$/),
  /** Origin the web Worker is addressed by (sets the Host header on service-binding calls). */
  WEB_ORIGIN: z.url(),
  /**
   * The `jobs` issuer's job-token secret (36 §3), used to mint the token for `POST /api/dispatch`. Optional in
   * the schema so a tick without it fails with a named `dispatch.not_configured` rather than a config error that
   * never reaches a log; the tick still throws, so the cron invocation is recorded as failed.
   */
  JOB_TOKEN_SECRET: z.string().min(32).optional(),
});

export type JobsVars = z.infer<typeof jobsEnvSchema>;

export class ConfigInvalidError extends Error {
  override readonly name = 'ConfigInvalidError';
  readonly code = 'CONFIG_INVALID';
  readonly variables: readonly string[];
  constructor(variables: readonly string[]) {
    super(`CONFIG_INVALID: ${variables.join(', ')}`);
    this.variables = variables;
  }
}

export function parseJobsVars(source: Readonly<Record<string, unknown>>): JobsVars {
  const result = jobsEnvSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigInvalidError([...new Set(result.error.issues.map((i) => String(i.path[0] ?? '?')))]);
  }
  return result.data;
}
