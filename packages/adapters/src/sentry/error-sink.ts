/**
 * Sentry ErrorSink over the envelope endpoint (`POST /api/<project_id>/envelope/`,
 * `application/x-sentry-envelope`; Sentry SDK developer docs). No DSN yet (working agreement):
 * `createSentryErrorSink(undefined)` returns null and the reporter in @pantheons/observability is
 * disabled. The report already holds only what 33 §8.4 allows (no bodies, user `{ id }` only).
 */
import type { ErrorReport, ErrorSink } from '@pantheons/observability';
import { ProviderError, defaultFetch, type FetchLike } from '../http';

export interface ParsedDsn {
  readonly publicKey: string;
  readonly host: string;
  readonly projectId: string;
  readonly envelopeUrl: string;
  readonly dsn: string;
}

export function parseDsn(dsn: string): ParsedDsn {
  const m = /^https:\/\/([^@/]+)@([^/]+)\/(\d+)$/.exec(dsn.trim());
  if (!m) throw new Error('Sentry DSN must look like https://<key>@<host>/<project_id>');
  const [, publicKey = '', host = '', projectId = ''] = m;
  return { publicKey, host, projectId, envelopeUrl: `https://${host}/api/${projectId}/envelope/`, dsn: dsn.trim() };
}

export class SentryEnvelopeSink implements ErrorSink {
  constructor(
    private readonly dsn: ParsedDsn,
    private readonly newEventId: () => string,
    private readonly now: () => string,
    private readonly fetchImpl: FetchLike = defaultFetch,
  ) {}

  /** Builds the envelope text: header line, item header line, event payload line. */
  envelope(report: ErrorReport): string {
    const eventId = this.newEventId();
    const sentAt = this.now();
    const event = {
      event_id: eventId,
      timestamp: sentAt,
      platform: 'javascript',
      level: report.level,
      environment: report.environment,
      release: report.release,
      fingerprint: report.fingerprint,
      tags: report.tags,
      ...(report.user ? { user: { id: report.user.id } } : {}),
      ...(report.exception ? { exception: { values: [{ type: report.exception.type, value: report.exception.value }] } } : {}),
      ...(report.traceId ? { contexts: { trace: { trace_id: report.traceId, span_id: report.traceId.slice(0, 16) } } } : {}),
    };
    const payload = JSON.stringify(event);
    return [JSON.stringify({ event_id: eventId, sent_at: sentAt, dsn: this.dsn.dsn }), JSON.stringify({ type: 'event', content_type: 'application/json' }), payload].join('\n');
  }

  async send(report: ErrorReport): Promise<void> {
    const response = await this.fetchImpl(this.dsn.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${this.dsn.publicKey}, sentry_client=pantheons-adapters/0.0.0`,
      },
      body: this.envelope(report),
    });
    if (!response.ok) throw new ProviderError('sentry', 'envelope', response.status);
  }
}

/** Null when no DSN is configured: error reporting stays off rather than failing. */
export function createSentryErrorSink(dsn: string | undefined, deps: { newEventId: () => string; now: () => string; fetchImpl?: FetchLike }): ErrorSink | null {
  if (dsn === undefined || dsn.trim() === '') return null;
  return new SentryEnvelopeSink(parseDsn(dsn), deps.newEventId, deps.now, deps.fetchImpl);
}
