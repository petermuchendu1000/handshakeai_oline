/**
 * Correlation IDs (33 §8.3): a UUIDv7 per inbound request, carried in the ActorContext, every outbox
 * envelope, audit row, ERR reference and log line, and used as the Sentry trace ID.
 */
import { isUuid, uuidV7FromParts, webCryptoRandom, type RandomSource, type Uuid } from '@pantheons/kernel';

export const CORRELATION_HEADER = 'x-correlation-id';

export function newCorrelationId(nowMs: number, random: RandomSource = webCryptoRandom): Uuid {
  return uuidV7FromParts(nowMs, random.bytes(10));
}

/**
 * The inbound header is honoured only on `/api/jobs/*` with a verified job token (33 §8.3 step 1);
 * everywhere else a fresh ID is generated.
 */
export function resolveCorrelationId(header: string | null, trustedJobCall: boolean, nowMs: number, random?: RandomSource): Uuid {
  if (trustedJobCall && header !== null && isUuid(header)) return header.toLowerCase() as Uuid;
  return newCorrelationId(nowMs, random);
}

/** Sentry's trace ID is 32 hex characters: the correlation UUID without dashes (33 §8.3 step 2). */
export function traceIdFor(correlationId: string): string {
  if (!isUuid(correlationId)) throw new TypeError('Correlation ID must be a UUID');
  return correlationId.replace(/-/g, '').toLowerCase();
}

/** `sentry-trace: <trace id>-<span id>-<sampled>` sent by the jobs Worker so one causal chain is one trace. */
export function sentryTraceHeader(correlationId: string, spanId: string, sampled: boolean): string {
  if (!/^[0-9a-f]{16}$/.test(spanId)) throw new TypeError('Span ID must be 16 hex characters');
  return `${traceIdFor(correlationId)}-${spanId}-${sampled ? '1' : '0'}`;
}
