/**
 * Module 22's runtime (comms flows/runtime.ts) assembled from configuration (37 §5, §8). Every port fails closed when
 * its configuration is missing, never insecure: no Resend key → the Receiving/retrieve API returns null (reconcile
 * and inbound degrade, never silently accept); no Svix secret → the webhook routes answer 503 (`resendWebhookSecret`
 * is null); no KEK → key wrap throws on first use; no pepper → address hashing rejects (bounce suppression cannot run
 * rather than hash with a guessed key). The notification signal is a no-op until Supabase Realtime is wired (22 §2.2,
 * signal only). Secrets come from the environment (ADR-0031), never the repository.
 *
 * Variables (names decided in build, reported for Doppler): RESEND_API_KEY (present), RESEND_WEBHOOK_SECRET,
 * COMMS_UNSUBSCRIBE_KEY, IAM_HASH_PEPPER (shared keyed hash, R-070), KEK_PII_V<n>/KEK_SECRETS_V<n>, APP_ORIGIN,
 * LABS_ORIGIN, OPS_ORIGIN, MAILPIT_URL (local), AUTH_EMAIL_FROM.
 */
import 'server-only';
import { ResendEmailPort, systemClock, WebCryptoKeyWrap } from '@pantheons/adapters';
import {
  FetchWebhookSender,
  ResendRestApi,
  type AddressHasher,
  type CommsOrigins,
  type CommsRuntime,
  type NotificationSignal,
  type ResendApi,
} from '@pantheons/comms';
import { HmacKeyedHasher } from '@pantheons/iam';
import type { EmailPort } from '@pantheons/kernel';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';
import { MailpitEmailPort } from './mailpit-email';

const env = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim().length > 0 ? v : undefined;
};

/** Local → Mailpit, else Resend; otherwise a port that rejects (no provider configured). */
function emailPort(): EmailPort {
  const server = getServerEnv();
  if (server.ENVIRONMENT === 'local' && server.MAILPIT_URL) return new MailpitEmailPort(server.MAILPIT_URL);
  if (server.RESEND_API_KEY) return new ResendEmailPort(server.RESEND_API_KEY);
  return { send: async () => Promise.reject(new Error('COMMS.EMAIL_PROVIDER_NOT_CONFIGURED')) };
}

/** Resend REST beyond sending; returns null everywhere when no key, so reconcile/inbound degrade without throwing. */
function resendApi(): ResendApi {
  const key = env('RESEND_API_KEY');
  if (key) return new ResendRestApi(key);
  return { getReceivedEmail: async () => null, getSentEmailStatus: async () => null };
}

/** AddressHasher over 10's keyed hash (R-070): HMAC-SHA-256 of `email:<address>`; rejects when the pepper is absent. */
function addressHasher(): AddressHasher {
  const pepper = env('IAM_HASH_PEPPER');
  if (!pepper) return { hash: async () => Promise.reject(new Error('COMMS.ADDRESS_HASHER_NOT_CONFIGURED')) };
  const keyed = new HmacKeyedHasher(pepper);
  return { hash: (normalisedAddress: string) => keyed.hash('email', normalisedAddress) };
}

/** Supabase Realtime broadcast is not wired yet (v1); the signal is a no-op so sends never fail on it. */
const noopSignal: NotificationSignal = { notificationsChanged: async () => {} };

function origins(): CommsOrigins {
  const local = getServerEnv().ENVIRONMENT === 'local';
  return {
    app: env('APP_ORIGIN') ?? (local ? 'http://app.localhost:3000' : 'https://app.pantheonsai.com'),
    labs: env('LABS_ORIGIN') ?? (local ? 'http://labs.localhost:3000' : 'https://labs.pantheonsai.com'),
    ops: env('OPS_ORIGIN') ?? (local ? 'http://ops.localhost:3000' : 'https://ops.pantheonsai.com'),
    // The public site, where a visitor's CTA and unsubscribe link live. Declared here rather than derived from
    // APP_ORIGIN's host label, so no one has to guess how the app host relates to the apex (22 CommsOrigins).
    public: env('PUBLIC_ORIGIN') ?? (local ? 'http://localhost:3000' : 'https://pantheonsai.com'),
  };
}

/** One-click unsubscribe key (RFC 8058); the dedicated secret, else 10's pepper, else a dev-only constant. */
function unsubscribeKey(): Uint8Array {
  const source = env('COMMS_UNSUBSCRIBE_SECRET') ?? env('COMMS_UNSUBSCRIBE_KEY') ?? env('IAM_HASH_PEPPER') ?? 'dev-only-comms-unsubscribe-key-not-for-production';
  return new TextEncoder().encode(source);
}

let runtime: CommsRuntime | undefined;

export function commsRuntime(): CommsRuntime {
  if (runtime) return runtime;
  runtime = {
    clock: systemClock,
    email: emailPort(),
    resend: resendApi(),
    webhooks: new FetchWebhookSender(),
    keys: new WebCryptoKeyWrap(process.env),
    hasher: addressHasher(),
    signal: noopSignal,
    origins: origins(),
    emailFrom: env('AUTH_EMAIL_FROM') ? `Pantheons AI <${env('AUTH_EMAIL_FROM')}>` : 'Pantheons AI <no-reply@mail.pantheonsai.com>',
    resendWebhookSecret: env('RESEND_WEBHOOK_SECRET') ?? null,
    unsubscribeKey: unsubscribeKey(),
    command: runCommand,
    query: runQuery,
  };
  return runtime;
}
