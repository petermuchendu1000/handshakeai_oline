/**
 * Error reporting (33 §8.4). The wrapper decides WHAT is reported; an ErrorSink (Sentry, in
 * @pantheons/adapters) decides HOW. With no DSN configured the reporter is disabled, never a crash.
 */
import { isReportable, type AppError } from '@pantheons/kernel';

export interface ErrorReport {
  readonly fingerprint: readonly string[];
  readonly level: 'error' | 'warning';
  readonly tags: Readonly<Record<string, string>>;
  readonly user: { readonly id: string } | null;
  readonly exception: { readonly type: string; readonly value: string; readonly stack?: string } | null;
  readonly environment: string;
  readonly release: string;
  readonly traceId: string | null;
}

/** Port implemented by the Sentry adapter (26 §8 `ErrorSink`). */
export interface ErrorSink {
  send(report: ErrorReport): Promise<void>;
}

export interface ErrorContext {
  correlationId: string;
  route: string;
  /** Typed user ID only (33 §8.4: user context is `{ id }`). */
  userId?: string | null;
  pageId?: string;
}

export interface ErrorReporter {
  readonly enabled: boolean;
  /** Sends only `internal` and `dependency` errors; returns whether it sent. */
  reportAppError(error: AppError, context: ErrorContext): Promise<boolean>;
  reportException(error: unknown, context: ErrorContext): Promise<void>;
}

export interface ErrorReporterOptions {
  sink: ErrorSink | null;
  environment: string;
  release: string;
}

function tagsFor(context: ErrorContext, extra: Record<string, string>): Record<string, string> {
  return {
    correlation_id: context.correlationId,
    route: context.route,
    ...(context.pageId !== undefined ? { page_id: context.pageId } : {}),
    ...extra,
  };
}

export function createErrorReporter(options: ErrorReporterOptions): ErrorReporter {
  const sink = options.sink;
  const traceId = (c: ErrorContext): string | null => (/^[0-9a-f-]{36}$/i.test(c.correlationId) ? c.correlationId.replace(/-/g, '') : null);
  return {
    enabled: sink !== null,
    async reportAppError(error, context) {
      if (!sink || !isReportable(error)) return false;
      await sink.send({
        fingerprint: [error.code, context.route],
        level: 'error',
        tags: tagsFor(context, { error_code: error.code, ref_code: error.refCode, category: error.category }),
        user: context.userId ? { id: context.userId } : null,
        exception: { type: error.code, value: error.refCode },
        environment: options.environment,
        release: options.release,
        traceId: traceId(context),
      });
      return true;
    },
    async reportException(error, context) {
      if (!sink) return;
      const e = error instanceof Error ? error : new Error('Non-Error thrown');
      await sink.send({
        fingerprint: [e.name, context.route],
        level: 'error',
        tags: tagsFor(context, {}),
        user: context.userId ? { id: context.userId } : null,
        // The message can carry data; only the type and stack frames are sent (00 §14).
        exception: { type: e.name, value: e.name, ...(e.stack !== undefined ? { stack: scrubStack(e.stack) } : {}) },
        environment: options.environment,
        release: options.release,
        traceId: traceId(context),
      });
    },
  };
}

/** Keeps stack frame lines only, dropping the first line (the message). */
export function scrubStack(stack: string): string {
  return stack
    .split('\n')
    .filter((line) => /^\s+at\s/.test(line))
    .join('\n');
}

const HEADER_ALLOWLIST = new Set(['user-agent', 'content-type', 'x-correlation-id', 'cf-ray']);

/**
 * `beforeSend` scrubbing for the SDK path (33 §8.4): no request bodies, cookies or query strings; only
 * allow-listed headers; user is `{ id }` only.
 */
export function scrubSentryEvent<T extends { request?: { data?: unknown; cookies?: unknown; query_string?: unknown; headers?: Record<string, string>; url?: string }; user?: { id?: string } & Record<string, unknown> }>(event: T): T {
  const out = { ...event };
  if (out.request) {
    const headers = Object.fromEntries(Object.entries(out.request.headers ?? {}).filter(([k]) => HEADER_ALLOWLIST.has(k.toLowerCase())));
    const url = out.request.url?.split('?')[0];
    out.request = { headers, ...(url !== undefined ? { url } : {}) };
  }
  if (out.user) out.user = out.user.id !== undefined ? { id: out.user.id } : {};
  return out;
}
