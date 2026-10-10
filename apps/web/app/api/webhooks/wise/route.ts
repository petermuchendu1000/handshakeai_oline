/**
 * `POST /api/webhooks/wise`: Wise transfer state-change deliveries for module 17 (17 §4.5 item 5). The raw body is
 * read once and handed to the Wise adapter, which verifies the `X-Signature-SHA256` RSA signature against the Wise
 * public key BEFORE the body is parsed; nothing from an unsigned body reaches a command. The normalised event maps to
 * ApplyPayoutResult, deduplicated by the provider event id.
 *
 * The provider account is resolved first, because the verifying key belongs to it: `?account=<provider_accounts.id>`,
 * else `PAY_WISE_PROVIDER_ACCOUNT_ID`, else the account whose `external_account_ref` is the delivery's Wise profile
 * id, else the single active Wise account. Unresolvable → 503 and nothing is read from the body. Wise retries on 5xx.
 *
 * [decided in build: as for the Stripe route, `platform.receive_webhook` is not granted to `writer_pay`, so the raw
 * payload is not stored in 26's webhook inbox here. Reported.]
 */
import { NextResponse, type NextRequest } from 'next/server';
import { handleWiseWebhook } from '@pantheons/pay';
import { HTTP_STATUS, systemActor } from '@pantheons/kernel';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { payRuntime, resolveProviderAccountId } from '@/server/pay-runtime';

/** The Wise profile id a delivery names, used only to match an account we already hold. */
function wiseAccountRefs(rawBody: string): string[] {
  try {
    const evt = JSON.parse(rawBody) as { data?: { resource?: { profile_id?: unknown; account_id?: unknown } } };
    const resource = evt.data?.resource ?? {};
    return [resource.profile_id, resource.account_id].filter((v): v is string | number => typeof v === 'string' || typeof v === 'number').map(String);
  } catch {
    return [];
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) return NextResponse.json({ code: 'PAY.WEBHOOK_TOO_LARGE' }, { status: 413, headers: { 'cache-control': 'no-store' } });
  const hint = request.nextUrl.searchParams.get('account') ?? process.env.PAY_WISE_PROVIDER_ACCOUNT_ID ?? null;
  const providerAccountId = await resolveProviderAccountId('wise', hint, wiseAccountRefs(rawBody));
  if (!providerAccountId) return NextResponse.json({ code: 'PAY.PROVIDER_ACCOUNT_NOT_CONFIGURED' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  const headers = Object.fromEntries([...request.headers.entries()]);
  const actor = systemActor('pay.poll_payouts', correlationId);
  const result = await handleWiseWebhook(payRuntime(), actor, providerAccountId, rawBody, headers);
  // The error's own category decides the status (kernel HTTP_STATUS), so an event about something we do not hold
  // answers 4xx and the provider stops retrying, while a genuine internal failure answers 5xx and is retried.
  if (!result.ok) return NextResponse.json({ code: result.error.code }, { status: HTTP_STATUS[result.error.category], headers: { 'cache-control': 'no-store' } });
  const outcome = result.value;
  const status = outcome.signatureValid ? 200 : 400;
  return NextResponse.json({ handled: outcome.handled, kind: outcome.kind }, { status, headers: { 'cache-control': 'no-store' } });
}
