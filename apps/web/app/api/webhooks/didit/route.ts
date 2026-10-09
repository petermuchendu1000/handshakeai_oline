/**
 * `POST /api/webhooks/didit`: Didit session status webhooks (11 §4.5; ADR-0005, ADR-0025; 35 R-092). The raw body is
 * read once and its HMAC-SHA256 signature (`X-Signature` over the raw bytes, or `X-Signature-V2` over the canonical
 * JSON) and `X-Timestamp` (±300 s) are verified before anything is parsed (Didit webhook docs, checked 9 Oct 2026).
 * Nothing from the body is stored: the decision carries image URLs and document data, so only the normalised result
 * (status, checks, document country and type, name match computed in memory) reaches ApplyIdentityVerificationResult.
 * Didit retries on 5xx; a duplicate is a no-op (terminal rows are frozen, repeats change nothing).
 * [decided in build: 26's ReceiveWebhook and its allowlisted `webhook_inbox` envelope are not built yet; until they
 * are, nothing is written to the inbox. Reported.]
 */
import { NextResponse, type NextRequest } from 'next/server';
import { handleIdentityWebhook } from '@pantheons/profile';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { profileRuntime } from '@/server/profile-runtime';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const correlationId = request.headers.get(CORRELATION_HEADER) ?? uuidV7();
  const raw = await request.text();
  if (raw.length > 1_000_000) return NextResponse.json({ code: 'PROFILE.WEBHOOK_TOO_LARGE' }, { status: 413 });
  const outcome = await handleIdentityWebhook(profileRuntime(), raw, request.headers, correlationId);
  return NextResponse.json({ code: outcome.code }, { status: outcome.status, headers: { 'cache-control': 'no-store' } });
}
