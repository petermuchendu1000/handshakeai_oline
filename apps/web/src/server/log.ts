/**
 * One JSON object per log line (33 §8.2): typed fields, event names from the closed list,
 * no free text. The only console caller in apps/web; moves to @pantheons/observability when
 * that package exists.
 */
export interface LogFields {
  event: 'config.invalid' | 'request.completed' | 'security.denied';
  env?: string;
  release?: string;
  correlation_id?: string;
  surface?: string;
  error_code?: string | null;
  variables?: readonly string[];
}

export function logError(fields: LogFields, now: Date = new Date()): void {
  console.error(JSON.stringify({ ts: now.toISOString(), level: 'error', service: 'web', ...fields }));
}
