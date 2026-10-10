/**
 * `POST /api/webhooks/stripe`: Stripe Connect / Global Payouts event deliveries for module 17 (17 §4.5 item 5).
 * The raw body is read once and handed to the rail adapter, which verifies the `Stripe-Signature` HMAC and the ±300 s
 * timestamp BEFORE the body is parsed; nothing from an unsigned body reaches a command. The normalised event maps to
 * ApplyPayoutResult (deduplicated by the provider event id) or ApplyPayeeStatus.
 *
 * The provider account is resolved first, because the signing secret belongs to it: `?account=<provider_accounts.id>`
 * when the endpoint is registered per account, else `PAY_STRIPE_PROVIDER_ACCOUNT_ID`, else the account whose
 * `external_account_ref` the payload names, else the single active Stripe account. Unresolvable → 503 and nothing is
 * read from the body: a retried delivery is accepted once an account exists. Stripe retries on 5xx.
 *
 * [decided in build: `platform.receive_webhook` is granted to `writer_comms` and `writer_platform` only, so the raw
 * payload is NOT stored in 26's webhook inbox here. Reported to the platform owner; ApplyPayoutResult's
 * `provider_event_ref` deduplication is what makes a repeated delivery a no-op in the meantime.]
 */
import { NextResponse, type NextRequest } from 'next/server';
import { handleStripeWebhook } from '@pantheons/pay';
import { HTTP_STATUS, systemActor } from '@pantheons/kernel';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { payRuntime, resolveProviderAccountId } from '@/server/pay-runtime';

/** Account references Stripe puts in a delivery, used only to match an account we already hold. */
function stripeAccountRefs(rawBody: string): string[] {
  try {
    const evt = JSON.parse(rawBody) as { account?: unknown; data?: { object?: Record<string, unknown> } };
    const object = evt.data?.object ?? {};
    return [evt.account, object['financial_account'], object['destination']].filter((v): v is string => typeof v === 'string' && v.length > 0);
  } catch {
    return [];
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) return NextResponse.json({ code: 'PAY.WEBHOOK_TOO_LARGE' }, { status: 413, headers: { 'cache-control': 'no-store' } });
  const hint = request.nextUrl.searchParams.get('account') ?? process.env.PAY_STRIPE_PROVIDER_ACCOUNT_ID ?? null;
  const providerAccountId = await resolveProviderAccountId('stripe', hint, stripeAccountRefs(rawBody));
  if (!providerAccountId) return NextResponse.json({ code: 'PAY.PROVIDER_ACCOUNT_NOT_CONFIGURED' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  const headers = Object.fromEntries([...request.headers.entries()]);
  const actor = systemActor('pay.poll_payouts', correlationId);
  const result = await handleStripeWebhook(payRuntime(), actor, providerAccountId, rawBody, headers);
  // The error's own category decides the status (kernel HTTP_STATUS), so an event about something we do not hold
  // answers 4xx and the provider stops retrying, while a genuine internal failure answers 5xx and is retried.
  if (!result.ok) return NextResponse.json({ code: result.error.code }, { status: HTTP_STATUS[result.error.category], headers: { 'cache-control': 'no-store' } });
  const outcome = result.value;
  // An invalid signature is a client error, never a retry: Stripe must not resend a delivery we refused.
  const status = outcome.signatureValid ? 200 : 400;
  return NextResponse.json({ handled: outcome.handled, kind: outcome.kind }, { status, headers: { 'cache-control': 'no-store' } });
}
