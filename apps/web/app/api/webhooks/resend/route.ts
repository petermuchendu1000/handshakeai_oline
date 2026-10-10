/**
 * `POST /api/webhooks/resend`: Resend's email.* status webhooks (sent, delivered, bounced, complained, failed,
 * opened, clicked). Svix-signed (`svix-id`, `svix-timestamp`, `svix-signature`); the signature is verified before
 * the body is parsed (00 §14). 22's `ingestResendWebhook` stores the raw payload once (platform.receive_webhook)
 * and applies the status with comms.ApplyProviderStatus. The body is never stored unless the signature is valid.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { ingestResendWebhook } from '@pantheons/comms';
import { commsRuntime } from '@/server/comms-runtime';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const outcome = await ingestResendWebhook(commsRuntime(), {
    endpoint: '/api/webhooks/resend',
    headers: { id: request.headers.get('svix-id'), timestamp: request.headers.get('svix-timestamp'), signature: request.headers.get('svix-signature') },
    body: await request.text(),
    correlationId,
  });
  return NextResponse.json(outcome.status === 200 ? { result: outcome.result } : { reason: outcome.reason }, { status: outcome.status, headers: { 'cache-control': 'no-store' } });
}
