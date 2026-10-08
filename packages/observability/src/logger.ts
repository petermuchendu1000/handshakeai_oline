/**
 * The structured logger (33 §8.2): one JSON object per line, the only code allowed to call console.
 */
import type { RandomSource } from '@pantheons/kernel';
import { LOG_EVENTS, sanitiseFields, type LogEvent, type LogFields, type LogLevel } from './fields';

const EVENT_SET: ReadonlySet<string> = new Set(LOG_EVENTS);

export interface LogLine extends Record<string, unknown> {
  ts: string;
  level: LogLevel;
  event: LogEvent;
}

export interface LogSink {
  write(level: LogLevel, line: LogLine): void;
}

/** Workers Logs indexes JSON written to the console (`observability.enabled` in wrangler.jsonc). */
export const consoleSink: LogSink = {
  write(level, line) {
    const text = JSON.stringify(line);
    if (level === 'error') console.error(text);
    else if (level === 'warn') console.warn(text);
    else console.log(text);
  },
};

/** Local development: the same fields, readable. */
export const prettySink: LogSink = {
  write(level, line) {
    const { ts, event, ...rest } = line;
    const pairs = Object.entries(rest)
      .filter(([k]) => k !== 'level')
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(' ');
    console.log(`${ts} ${level.toUpperCase().padEnd(5)} ${event} ${pairs}`);
  },
};

export interface LoggerOptions {
  service: 'web' | 'jobs' | (string & {});
  environment: string;
  release: string;
  sink?: LogSink;
  /** `debug` is off outside local (33 §8.2). */
  debug?: boolean;
  /** Head sampling for `info` lines in basis points (`platform.log_info_sample_bps`, default 10,000 = all). */
  infoSampleBps?: number;
  random?: RandomSource;
  now?: () => string;
}

export interface Logger {
  debug(event: LogEvent, fields?: LogFields): void;
  info(event: LogEvent, fields?: LogFields): void;
  warn(event: LogEvent, fields?: LogFields): void;
  /** Errors always carry an `ERR-` reference (33 §8.2). */
  error(event: LogEvent, fields: LogFields & { ref_code: string }): void;
  /** A child logger whose fields are added to every line (correlation ID, route, actor). */
  with(fields: LogFields): Logger;
}

export function createLogger(options: LoggerOptions, bound: LogFields = {}): Logger {
  const sink = options.sink ?? (options.environment === 'local' ? prettySink : consoleSink);
  const sampleBps = options.infoSampleBps ?? 10_000;
  const now = options.now ?? (() => new Date().toISOString());
  const sampled = (): boolean => {
    if (sampleBps >= 10_000) return true;
    if (sampleBps <= 0) return false;
    const bytes = (options.random ?? { bytes: (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)) }).bytes(2);
    return ((bytes[0] ?? 0) * 256 + (bytes[1] ?? 0)) % 10_000 < sampleBps;
  };
  const emit = (level: LogLevel, event: LogEvent, fields: LogFields | undefined): void => {
    if (level === 'debug' && !options.debug) return;
    if (level === 'info' && !sampled()) return;
    if (!EVENT_SET.has(event)) throw new Error(`Log event ${String(event)} is not in the closed list (33 §8.2)`);
    const { clean, rejected } = sanitiseFields({ ...bound, ...(fields ?? {}) });
    const line: LogLine = {
      ts: now(),
      level,
      event,
      service: options.service,
      env: options.environment,
      release: options.release,
      ...clean,
      ...(rejected.length > 0 ? { rejected_fields: rejected.sort() } : {}),
    };
    sink.write(level, line);
  };
  return {
    debug: (event, fields) => emit('debug', event, fields),
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
    with: (fields) => createLogger(options, { ...bound, ...fields }),
  };
}
