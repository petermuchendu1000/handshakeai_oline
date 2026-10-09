/**
 * Outbound lab webhooks (22 §3.4, §3.5, §4.6, §5.3.1). Pure rules: URL policy, the public catalogue, payload
 * projection from source events, retry backoff and the disable rule.
 */
export const WEBHOOK_EVENT_TYPES = ['delivery.ready', 'quality.alert', 'standard.published', 'issue.updated'] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];
export const WEBHOOK_API_VERSION = '2026-10';

export interface WebhookCatalogueEntry {
  readonly eventType: WebhookEventType | 'ping';
  readonly sourceEvents: readonly string[];
  readonly payloadFields: readonly string[];
  readonly version: string;
}

/** §5.3.1 (published language for labs, L-17). */
export const WEBHOOK_CATALOGUE: readonly WebhookCatalogueEntry[] = [
  { eventType: 'delivery.ready', sourceEvents: ['delivery.batch.delivered'], payloadFields: ['batch_id', 'project_id', 'item_count', 'schema_version', 'standard_version', 'files', 'datasheet_url', 'download_url'], version: WEBHOOK_API_VERSION },
  { eventType: 'quality.alert', sourceEvents: ['quality.quality_alert.raised', 'quality.quality_alert.recovered'], payloadFields: ['project_id', 'metric_key', 'value', 'threshold', 'window', 'n', 'method_version', 'state'], version: WEBHOOK_API_VERSION },
  { eventType: 'standard.published', sourceEvents: ['labs.standard_release.published', 'labs.standard_release.effective'], payloadFields: ['standard_id', 'version', 'effective_at', 'grace_days', 'phase'], version: WEBHOOK_API_VERSION },
  { eventType: 'issue.updated', sourceEvents: ['quality.lab_issue.raised', 'quality.lab_issue.resolved'], payloadFields: ['issue_id', 'project_id', 'status', 'resolution_type'], version: WEBHOOK_API_VERSION },
  { eventType: 'ping', sourceEvents: [], payloadFields: ['endpoint_id', 'sent_at'], version: WEBHOOK_API_VERSION },
];

export function webhookTypeFor(sourceEventType: string): WebhookEventType | null {
  const entry = WEBHOOK_CATALOGUE.find((e) => e.sourceEvents.includes(sourceEventType));
  return entry && entry.eventType !== 'ping' ? entry.eventType : null;
}

export function webhookSourceEvents(): string[] {
  return WEBHOOK_CATALOGUE.flatMap((e) => e.sourceEvents);
}

const PRACTITIONER_FIELDS = /(^|_)(practitioner|user|email|name|phone)(_|$)/;

/**
 * The pseudonymous payload of a webhook (X10, COM-8): only the catalogue's fields, never a practitioner identifier.
 * Signed download URLs are not stored; the sender mints them (22 §4.6).
 */
export function projectWebhookPayload(type: WebhookEventType, source: { type: string; aggregateId: string; payload: Readonly<Record<string, unknown>> }): Record<string, unknown> {
  const entry = WEBHOOK_CATALOGUE.find((e) => e.eventType === type);
  const out: Record<string, unknown> = {};
  for (const field of entry?.payloadFields ?? []) {
    if (field === 'download_url' || field === 'datasheet_url') continue;
    if (PRACTITIONER_FIELDS.test(field)) continue;
    if (field in source.payload) out[field] = source.payload[field];
  }
  if (type === 'quality.alert') out['state'] = source.type.endsWith('.recovered') ? 'recovered' : 'raised';
  if (type === 'standard.published') out['phase'] = source.type.endsWith('.effective') ? 'effective' : 'published';
  if (type === 'standard.published' && !('standard_id' in out) && 'standard_release_id' in source.payload) out['standard_id'] = source.payload['standard_release_id'];
  if (type === 'issue.updated') out['status'] = source.type.endsWith('.resolved') ? 'resolved' : 'raised';
  return out;
}

export function containsPractitionerIdentifier(payload: unknown): boolean {
  if (payload === null || typeof payload !== 'object') return false;
  return Object.entries(payload as Record<string, unknown>).some(([k, v]) => PRACTITIONER_FIELDS.test(k) || containsPractitionerIdentifier(v));
}

/** Webhook body sent to the receiver. */
export function webhookBody(input: { deliveryId: string; type: WebhookEventType | 'ping'; createdAt: string; data: Readonly<Record<string, unknown>> }): string {
  return JSON.stringify({ id: input.deliveryId, type: input.type, api_version: WEBHOOK_API_VERSION, created_at: input.createdAt, data: input.data });
}

/** Retry schedule after a failed attempt: 30 s, 2 m, 10 m, 30 m, 1 h, 3 h, 6 h, 12 h (22 §3.5). */
export const WEBHOOK_BACKOFF_SECONDS: readonly number[] = [30, 120, 600, 1800, 3600, 10800, 21600, 43200];

export function webhookRetryAt(at: string, attemptNo: number): string {
  const s = WEBHOOK_BACKOFF_SECONDS[Math.min(Math.max(attemptNo - 1, 0), WEBHOOK_BACKOFF_SECONDS.length - 1)] ?? 43200;
  return new Date(Date.parse(at) + s * 1000).toISOString();
}

export type AttemptClass = 'success' | 'retry' | 'permanent' | 'gone';
export type ErrorClass = 'timeout' | 'dns' | 'tls' | 'connection' | 'http_4xx' | 'http_5xx' | 'http_410';

export function classifyAttempt(statusCode: number | null, error: ErrorClass | null): { outcome: AttemptClass; errorClass: ErrorClass | null } {
  if (statusCode !== null && statusCode >= 200 && statusCode < 300) return { outcome: 'success', errorClass: null };
  if (statusCode === 410) return { outcome: 'gone', errorClass: 'http_410' };
  if (statusCode === 429) return { outcome: 'retry', errorClass: 'http_4xx' };
  if (statusCode !== null && statusCode >= 500) return { outcome: 'retry', errorClass: 'http_5xx' };
  if (statusCode !== null && statusCode >= 400) return { outcome: 'permanent', errorClass: 'http_4xx' };
  return { outcome: 'retry', errorClass: error ?? 'connection' };
}

/** Disable after `failuresToDisable` consecutive failures spanning at least 24 h, or on 410 (22 §3.4). */
export function shouldDisable(failureStreak: number, failuresToDisable: number, firstFailureAt: string | null, at: string, gone: boolean): boolean {
  if (gone) return true;
  if (failureStreak < failuresToDisable || firstFailureAt === null) return false;
  return Date.parse(at) - Date.parse(firstFailureAt) >= 24 * 3600 * 1000;
}

const PRIVATE_V4 = [/^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** https only, ≤ 2048 chars, host not private, loopback or link-local (22 §2.2 `url`). */
export function webhookUrlAllowed(url: string): boolean {
  if (url.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (PRIVATE_V4.some((r) => r.test(host))) return false;
  if (host.startsWith('[') || host.includes(':')) {
    const h = host.replace(/^\[|\]$/g, '');
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return false;
  }
  return host.includes('.');
}
