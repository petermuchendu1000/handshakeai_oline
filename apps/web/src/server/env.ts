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
  /**
   * HMAC pepper for the analytics subject hash, `distinct_sha256 = HMAC(ANALYTICS_ID_PEPPER, user_id)` (26 §4.11
   * item 5, 34 §4.4 item 4, ADR-0008; 30 §6.2 rotates it yearly, which breaks cross-year linkage on purpose).
   * Optional, and the absence is load-bearing: without it the composition root puts no `analyticsSubjectHash`
   * port on the CommandEnvironment and `platform.on_account_deletion_completed` fails closed with
   * PLATFORM.DEPENDENCY_UNAVAILABLE and retries, so an erasure is deferred, never silently skipped (C15).
   */
  ANALYTICS_ID_PEPPER: z.string().min(32).optional(),
  /** Supabase Send Email Hook secret, `v1,whsec_<base64>` (36 SB-13). */
  SUPABASE_AUTH_HOOK_SECRET: z.string().regex(/^v1,whsec_[A-Za-z0-9+/=]+$/).optional(),
  /** Sender of auth email (S-02 names it): `no-reply@mail.pantheonsai.com` in staging and production. */
  AUTH_EMAIL_FROM: z.email().optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  /** Local mail catcher (Supabase's Mailpit), used instead of Resend when ENVIRONMENT is local. */
  MAILPIT_URL: z.url().optional(),
  /**
   * Cloudflare Turnstile (`02` row 14; 36 CF-9). The SECRET verifies a posted token server-side; the SITE key is
   * public and is rendered into the widget on public forms (`(marketing)/_components/bot-check.tsx`).
   *
   * Both are optional, and deliberately so: no Turnstile widget exists on the Cloudflare account yet
   * (`docs/founder_decisions_needed.md`). Absent they fail CLOSED, never open — with no site key there is no
   * widget and so no token, and with no secret the verification reports `unavailable`; either way every command
   * that requires the check refuses the submission (14 §8, 23 §8). The forms say so on the page rather than
   * accepting details they cannot store. Setting both turns the check on with no other change.
   */
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  TURNSTILE_SITE_KEY: z.string().min(1).optional(),
  CI_JOB_TOKEN_SECRET: z.string().min(32).optional(),
  BACKUP_JOB_TOKEN_SECRET: z.string().min(32).optional(),
  // Surface origins used to build absolute links in emails and webhooks (22, 11). Optional: the runtimes fall back to
  // the environment's default hosts (local `http://<surface>.localhost:3000`, else `https://<surface>.pantheonsai.com`).
  APP_ORIGIN: z.url().optional(),
  LABS_ORIGIN: z.url().optional(),
  OPS_ORIGIN: z.url().optional(),
  // Communications (22). All optional so the Worker boots without a provider; `comms-runtime.ts` fails each port
  // closed when its secret is absent (no provider → the Receiving API returns null; no Svix secret → the webhook
  // routes answer 503; no unsubscribe key → one-click links fall back to 10's pepper, then a dev-only constant).
  /** Svix secret of the Resend webhook endpoints, `whsec_…`. */
  RESEND_WEBHOOK_SECRET: z.string().min(1).optional(),
  /** HMAC key for RFC 8058 one-click unsubscribe tokens (`COMMS_UNSUBSCRIBE_SECRET` is the preferred name). */
  COMMS_UNSUBSCRIBE_KEY: z.string().min(1).optional(),
  COMMS_UNSUBSCRIBE_SECRET: z.string().min(1).optional(),
  /** 256-bit secrets key-encryption key, base64 (`KEK_SECRETS_V<n>`): comms key-wrap, record/ledger token cipher. */
  KEK_SECRETS_V1: z.string().min(1).optional(),
  // Support (24) answer model (Workers AI), flag-gated; unconfigured → the unavailable model (no auto-answers).
  SUPPORT_WORKERS_AI_ACCOUNT_ID: z.string().min(1).optional(),
  SUPPORT_WORKERS_AI_API_TOKEN: z.string().min(1).optional(),
  /** Quality (16) sampling keyring, base64 per version (`QUALITY_SAMPLING_KEY_V<n>`); unconfigured → review more. */
  QUALITY_SAMPLING_KEY_V1: z.string().min(1).optional(),
  // Panels, matching and staffing (14). HMAC pepper for the waitlist email hash and confirm/unsubscribe tokens
  // (14 §2.2). Optional at boot; `staffing-runtime.ts` and the composition root fall back to a dev-only pepper so the
  // M-19 waitlist renders locally. A real deployment sets it (`wrangler secret bulk`, ADR-0031).
  STAFFING_HASH_PEPPER: z.string().min(32).optional(),
  // Labs (13) provider configuration (names per labs-runtime.ts). All optional and read directly from `process.env`
  // by `labs-runtime.ts`; declared here so a deploy's configuration is validated in one place and fails closed.
  CALCOM_API_KEY: z.string().min(1).optional(),
  LABS_CALCOM_BOOKING_URL: z.url().optional(),
  LABS_CALCOM_WEBHOOK_SECRET: z.string().min(1).optional(),
  LABS_IP_HASH_PEPPER: z.string().min(1).optional(),
  LABS_FAKE_PROVIDERS: z.string().optional(),
  // Profile (11) provider configuration (names per profile-runtime.ts). All optional and read directly from
  // `process.env` by `profile-runtime.ts`/`storage-admin-port.ts`; declared here so a deploy's configuration is
  // validated in one place and each port fails closed when its secret is absent. `SUPABASE_STORAGE_ADMIN_KEY` is
  // deliberately absent, as `SUPABASE_AUTH_ADMIN_KEY` is: `pantheons/admin-client-fence` (ADR-0016) keeps the admin
  // key names inside `storage-admin-port.ts` and `auth-admin-port.ts`, which read them from `process.env` and fail
  // closed, so naming either one here would breach the fence this schema cannot be inside.
  CLOUDFLARE_ACCOUNT_ID: z.string().min(1).optional(),
  CLOUDFLARE_WORKERS_AI_TOKEN: z.string().min(1).optional(),
  DIDIT_API_KEY: z.string().min(1).optional(),
  DIDIT_WORKFLOW_ID: z.string().min(1).optional(),
  DIDIT_DOCUMENT_ONLY_WORKFLOW_ID: z.string().min(1).optional(),
  DIDIT_WEBHOOK_SECRET: z.string().min(1).optional(),
  /** 256-bit PII key-encryption key, base64 (`KEK_PII_V<n>`); further versions are read straight from `process.env`. */
  KEK_PII_V1: z.string().min(1).optional(),
  PROFILE_CREDENTIAL_NUMBER_PEPPER: z.string().min(1).optional(),
  PROFILE_FAKE_PROVIDERS: z.string().optional(),
  // Pay (17) payout rails and document sealing (names per pay-runtime.ts). All optional and read directly from
  // `process.env` by `pay-runtime.ts`; declared here so a deploy's configuration is validated in one place and each
  // port fails closed when its secret is absent. No Stripe or Wise credentials exist yet (02 §3), so the default is
  // the FakeRail and `pay.payouts_enabled` is off.
  /** `live` selects the real Stripe/Wise adapters; anything else (including absent) keeps the FakeRail. */
  PAY_RAILS: z.enum(['fake', 'live']).optional(),
  /**
   * age (X25519) recipient public key for sealed pay documents (W-8BEN, statements; ADR-0017, 35 R-078). Further
   * versions are read straight from `process.env` as `FILES_AGE_RECIPIENT_V<n>`; the highest present version seals.
   * Absent → `submitTaxFormFlow` rejects rather than store a plaintext form.
   */
  FILES_AGE_RECIPIENT_V1: z.string().min(1).optional(),
  /**
   * The `pay.provider_accounts.id` a provider webhook belongs to, when the provider's payload does not name our
   * account. Optional: absent and unresolvable → the webhook route answers 503 and stores nothing.
   */
  PAY_STRIPE_PROVIDER_ACCOUNT_ID: z.uuid().optional(),
  PAY_WISE_PROVIDER_ACCOUNT_ID: z.uuid().optional(),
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
