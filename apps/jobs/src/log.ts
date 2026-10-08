/**
 * One JSON object per log line (33 §8.2): typed fields, event names from the closed list,
 * no free text. Moves to @pantheons/observability when that package exists.
 */
export type LogLevel = 'info' | 'warn' | 'error';

export interface LogFields {
  event: 'job.run.started' | 'job.run.finished' | 'config.invalid' | 'request.completed';
  env?: string;
  release?: string;
  correlation_id?: string;
  job?: string;
  outcome?: 'ok' | 'failed';
  error_code?: string | null;
  status?: number | null;
  duration_ms?: number;
  scheduled_time?: string;
  web_release?: string | null;
  variables?: readonly string[];
}

export function log(level: LogLevel, fields: LogFields, now: Date = new Date()): void {
  const line = JSON.stringify({ ts: now.toISOString(), level, service: 'jobs', ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}
