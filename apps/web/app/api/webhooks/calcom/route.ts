/**
 * `POST /api/webhooks/calcom`: Cal.com `BOOKING_CREATED` webhooks (13 §4.1 item 5, §5.4; ADR for ACLs). The raw body
 * is read once and its `x-cal-signature-256` HMAC verified in the module flow before anything is parsed; the booking
 * is then re-read from Cal.com (the webhook body is never trusted on its own) and attached to its lead. An unknown
 * lead is accepted and ignored. Cal.com retries on 5xx; attaching a booking is idempotent on the lead.
 * [decided in build: 26's ReceiveWebhook / allowlisted `webhook_inbox` is not built yet, so nothing is written to the
 * inbox; the signature is verified inline. The signing secret is `LABS_CALCOM_WEBHOOK_SECRET` (reported for Doppler).]
 */
import { NextResponse, type NextRequest } from 'next/server';
import { handleCalcomWebhook } from '@pantheons/labs';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { labsRuntime } from '@/server/labs-runtime';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const raw = await request.text();
  const secret = process.env['LABS_CALCOM_WEBHOOK_SECRET']?.trim() || null;
  const outcome = await handleCalcomWebhook(labsRuntime(), secret, raw, request.headers, correlationId);
  return NextResponse.json({ code: outcome.code }, { status: outcome.status, headers: { 'cache-control': 'no-store' } });
}
