/**
 * PostHog EU Cloud, analytics only (ADR-0008, ADR-0029): `POST https://eu.i.posthog.com/batch/` with
 * `api_key` and `batch[]` of `{event, properties.distinct_id, timestamp}` (PostHog capture docs,
 * checked 8 Oct 2026). Callers pass only consented, validated events with keyed IDs.
 */
import type { AnalyticsEvent, AnalyticsSink } from '@pantheons/kernel';
import { ProviderError, defaultFetch, type FetchLike } from '../http';

export const POSTHOG_EU_BATCH_URL = 'https://eu.i.posthog.com/batch/';

export class PostHogAnalyticsSink implements AnalyticsSink {
  constructor(
    private readonly projectApiKey: string,
    private readonly fetchImpl: FetchLike = defaultFetch,
    private readonly url: string = POSTHOG_EU_BATCH_URL,
  ) {}

  async capture(events: readonly AnalyticsEvent[]): Promise<void> {
    if (events.length === 0) return;
    const response = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: this.projectApiKey,
        batch: events.map((e) => ({ event: e.event, timestamp: e.occurredAt, properties: { ...e.properties, distinct_id: e.distinctId } })),
      }),
    });
    if (!response.ok) throw new ProviderError('posthog', 'capture_batch', response.status);
  }
}
