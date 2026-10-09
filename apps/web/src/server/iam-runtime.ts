/**
 * IAM's runtime (flows/runtime.ts) assembled from configuration. Each port fails closed when its configuration is
 * missing: no pepper or Supabase URL means sign-in is unavailable (S-01 dependency state), never insecure.
 */
import 'server-only';
import { ResendEmailPort, systemClock } from '@pantheons/adapters';
import { HmacKeyedHasher, JwksTokenVerifier, SupabaseAuthPort, type BotCheckPort, type IamRuntime } from '@pantheons/iam';
import { webCryptoRandom, type EmailPort } from '@pantheons/kernel';
import { authAdminPort } from './auth-admin-port';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';
import { MailpitEmailPort } from './mailpit-email';

export class IdentityNotConfiguredError extends Error {
  override readonly name = 'IdentityNotConfiguredError';
  constructor(readonly variables: readonly string[]) {
    super(`CONFIG_INVALID: ${variables.join(', ')}`);
  }
}

/**
 * Turnstile (10 §8 BotCheckPort). The S-01 widget needs a site key and a CSP change for challenges.cloudflare.com
 * (middleware, not this package); until both exist the check reports `unavailable` and the normal throttles apply.
 */
function botCheck(secret: string | undefined): BotCheckPort {
  if (!secret) return { verify: async () => 'unavailable' };
  return {
    async verify(token, remoteIp) {
      if (!token) return 'failed';
      try {
        const body = new URLSearchParams({ secret, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) });
        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
        if (!response.ok) return 'unavailable';
        return ((await response.json()) as { success?: boolean }).success ? 'passed' : 'failed';
      } catch {
        return 'unavailable';
      }
    },
  };
}

function emailPort(): EmailPort {
  const env = getServerEnv();
  if (env.ENVIRONMENT === 'local' && env.MAILPIT_URL) return new MailpitEmailPort(env.MAILPIT_URL);
  if (env.RESEND_API_KEY) return new ResendEmailPort(env.RESEND_API_KEY);
  return { send: async () => Promise.reject(new Error('No email provider configured')) };
}

let runtime: IamRuntime | undefined;

export function iamRuntime(): IamRuntime {
  if (runtime) return runtime;
  const env = getServerEnv();
  const missing = (['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'IAM_HASH_PEPPER', 'DATABASE_URL'] as const).filter((k) => !env[k]);
  if (missing.length > 0) throw new IdentityNotConfiguredError(missing);
  const supabaseUrl = env.SUPABASE_URL as string;
  runtime = {
    clock: systemClock,
    random: webCryptoRandom,
    hasher: new HmacKeyedHasher(env.IAM_HASH_PEPPER as string),
    auth: new SupabaseAuthPort(supabaseUrl, env.SUPABASE_PUBLISHABLE_KEY as string),
    authAdmin: authAdminPort(),
    tokens: new JwksTokenVerifier(supabaseUrl, () => Date.now()),
    botCheck: botCheck(env.TURNSTILE_SECRET_KEY),
    email: emailPort(),
    emailFrom: env.AUTH_EMAIL_FROM ?? 'no-reply@mail.pantheonsai.com',
    command: runCommand,
    query: runQuery,
  };
  return runtime;
}
