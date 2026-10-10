/**
 * `POST /api/webhooks/resend/inbound`: Resend inbound email (`email.received`) on `in.pantheonsai.com`. The webhook
 * carries metadata only; 22's `ingestResendWebhook` fetches the body from the Receiving API outside any transaction,
 * strips quoted history, hashes the sender with 10's keyed hash, and routes the mail to a ticket reply or the static
 * support inbox (comms.ReceiveInboundEmail → support). Svix-signed; verified before parsing (00 §14, 22 §4.8).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { ingestResendWebhook } from '@pantheons/comms';
import { commsRuntime } from '@/server/comms-runtime';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const outcome = await ingestResendWebhook(commsRuntime(), {
    endpoint: '/api/webhooks/resend/inbound',
    headers: { id: request.headers.get('svix-id'), timestamp: request.headers.get('svix-timestamp'), signature: request.headers.get('svix-signature') },
    body: await request.text(),
    correlationId,
  });
  return NextResponse.json(outcome.status === 200 ? { result: outcome.result } : { reason: outcome.reason }, { status: outcome.status, headers: { 'cache-control': 'no-store' } });
}
