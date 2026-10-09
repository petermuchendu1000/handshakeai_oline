/**
 * `POST /api/webhooks/supabase-auth/send-email`: Supabase Auth Send Email Hook (10 §4.1 step 5, 36 SB-13).
 * Path decision: 10 and 36 use this path, 22 §8 names `/api/hooks/auth-email`; 36 §6 item 3 settles on 10's path.
 * The raw body is read once for the signature check and never stored (it carries the OTP, 10 §4.1 step 5).
 * Success is an empty 200; an error is `{ error: { http_code, message } }` so Supabase shows a failure (Supabase
 * Send Email Hook docs, checked 8 Oct 2026).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { handleSendEmailHook } from '@pantheons/iam';
import { parameterNumber } from '@/server/composition';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { getServerEnv } from '@/server/env';
import { iamRuntime } from '@/server/iam-runtime';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const secret = getServerEnv().SUPABASE_AUTH_HOOK_SECRET;
  const fail = (status: number, message: string) => NextResponse.json({ error: { http_code: status, message } }, { status });
  if (!secret) return fail(503, 'hook_not_configured');
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const ttl = (await parameterNumber('iam.otp_ttl_seconds', correlationId)) ?? null;
  if (ttl === null) return fail(503, 'parameter_missing');
  const outcome = await handleSendEmailHook(iamRuntime(), {
    secret,
    headers: { id: request.headers.get('webhook-id'), timestamp: request.headers.get('webhook-timestamp'), signature: request.headers.get('webhook-signature') },
    body: await request.text(),
    correlationId,
    validMinutes: Math.round(ttl / 60),
  });
  if (outcome.status !== 200) return fail(outcome.status, outcome.reason);
  return NextResponse.json({}, { status: 200 });
}
