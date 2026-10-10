/**
 * Module 13's runtime (labs flows/runtime.ts) from configuration. Every port fails closed when its configuration is
 * missing: no Turnstile secret → bot checks are `unavailable` (M-43 accepts with the stricter per-IP limit); no
 * Cal.com key or booking URL → no booking link and the webhook ACL cannot confirm a booking; no Stripe → the fake
 * adapter locally, the unavailable adapter in production (invoices still work internally, L-22 shows "payment link
 * pending"); Documenso has no credentials, so signing always uses the in-app typed-signature fallback; the SOW PDF
 * renderer (26) is unwired. Secrets come from the environment (ADR-0031), never the repository.
 *
 * Variables (names decided in build, reported for Doppler): CALCOM_API_KEY (present), LABS_CALCOM_BOOKING_URL,
 * LABS_IP_HASH_PEPPER, TURNSTILE_SECRET_KEY, LABS_FAKE_PROVIDERS (local only).
 */
import 'server-only';
import { systemClock } from '@pantheons/adapters';
import {
  CalcomCalendar,
  FakeBilling,
  TurnstileBotCheck,
  TypedInAppSigning,
  UnavailableBilling,
  webCryptoSha256,
  type BillingPort,
  type LabsRuntime,
} from '@pantheons/labs';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';

const env = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim().length > 0 ? v : undefined;
};

let runtime: LabsRuntime | undefined;

export function labsRuntime(): LabsRuntime {
  if (runtime) return runtime;
  const server = getServerEnv();
  const local = server.ENVIRONMENT === 'local';
  const fakes = local && env('LABS_FAKE_PROVIDERS') === '1';
  const billing: BillingPort = fakes || local ? new FakeBilling() : new UnavailableBilling();
  runtime = {
    clock: systemClock,
    botCheck: new TurnstileBotCheck(env('TURNSTILE_SECRET_KEY') ?? null),
    calendar: new CalcomCalendar({ apiKey: env('CALCOM_API_KEY') ?? null, bookingPageUrl: env('LABS_CALCOM_BOOKING_URL') ?? null }),
    signing: new TypedInAppSigning(),
    billing,
    pdf: null,
    sha256: webCryptoSha256,
    ipHashPepper: env('LABS_IP_HASH_PEPPER') ?? env('IAM_HASH_PEPPER') ?? null,
    command: runCommand,
    query: runQuery,
  };
  return runtime;
}
