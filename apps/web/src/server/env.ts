/**
 * Server configuration schema (33 §4.3). Every variable and binding the web Worker reads is
 * declared here. A Worker with invalid configuration fails its first request with a logged
 * `config.invalid` / `CONFIG_INVALID` rather than run half-configured.
 *
 * Build once (DV5): nothing here is read at build time and there are no `NEXT_PUBLIC_*` values;
 * the same `.open-next` artefact runs in every environment. Values come from Wrangler `vars`
 * (non-secret) and `wrangler secret bulk` (secrets, ADR-0031), surfaced on `process.env` by
 * the OpenNext adapter.
 *
 * Variables marked "declared, not yet wired" are optional until the feature that uses them
 * lands; that feature makes them required.
 */
import { z } from 'zod';
import { ENVIRONMENTS } from './surface';

export const serverEnvSchema = z.object({
  ENVIRONMENT: z.enum(ENVIRONMENTS),
  /** Short or full git SHA of the deployed build; `dev` for a local server. */
  RELEASE_SHA: z.string().regex(/^(?:[0-9a-f]{7,40}|dev)$/),
  // Declared, not yet wired (Supabase, Sentry, jobs; 33 §4.3).
  SUPABASE_URL: z.url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SENTRY_DSN: z.url().optional(),
  JOB_TOKEN_SECRET: z.string().min(32).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class ConfigInvalidError extends Error {
  override readonly name = 'ConfigInvalidError';
  readonly code = 'CONFIG_INVALID';
  /** Names of the invalid variables only; never their values. */
  readonly variables: readonly string[];
  constructor(variables: readonly string[]) {
    super(`CONFIG_INVALID: ${variables.join(', ')}`);
    this.variables = variables;
  }
}

export function parseServerEnv(source: Readonly<Record<string, string | undefined>>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const variables = [...new Set(result.error.issues.map((i) => String(i.path[0] ?? '?')))];
    throw new ConfigInvalidError(variables);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/** Parsed configuration for this isolate; logs `config.invalid` once and throws if invalid. */
export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  try {
    cached = parseServerEnv(process.env);
    return cached;
  } catch (error) {
    if (error instanceof ConfigInvalidError) {
      // Typed JSON log line (33 §8.2); variable names only. Moves to @pantheons/observability.
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'error',
          event: 'config.invalid',
          service: 'web',
          error_code: error.code,
          variables: error.variables,
        }),
      );
    }
    throw error;
  }
}
