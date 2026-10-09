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
import { logError } from './log';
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
  // Identity and sign-in (10 §4.1, §8; 36 §4.6 Web Worker secrets). Optional at boot so pages that need no
  // database still render; `getIdentityConfig()` in src/server/iam-runtime.ts fails closed when one is missing.
  /** Postgres for local and CI (`app_server` through Hyperdrive in deployed Workers, ADR-0016). */
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//).optional(),
  /** HMAC pepper for keyed hashes of emails, IPs, nonces and codes (10 §2.2). */
  IAM_HASH_PEPPER: z.string().min(32).optional(),
  /** Supabase Send Email Hook secret, `v1,whsec_<base64>` (36 SB-13). */
  SUPABASE_AUTH_HOOK_SECRET: z.string().regex(/^v1,whsec_[A-Za-z0-9+/=]+$/).optional(),
  /** Sender of auth email (S-02 names it): `no-reply@mail.pantheonsai.com` in staging and production. */
  AUTH_EMAIL_FROM: z.email().optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  /** Local mail catcher (Supabase's Mailpit), used instead of Resend when ENVIRONMENT is local. */
  MAILPIT_URL: z.url().optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  CI_JOB_TOKEN_SECRET: z.string().min(32).optional(),
  BACKUP_JOB_TOKEN_SECRET: z.string().min(32).optional(),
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
      logError({ event: 'config.invalid', error_code: error.code, variables: error.variables });
    }
    throw error;
  }
}
