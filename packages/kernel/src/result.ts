/**
 * Result and AppError (00 §11). Commands and queries return a Result; they never throw for an
 * expected outcome. Throwing is reserved for bugs and makes the transaction roll back.
 */
import { newRefCode } from './ids/ref-codes';
import { errorPrefix, isSchemaName, type SchemaName } from './schemas';

export const ERROR_CATEGORIES = [
  'validation',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'precondition',
  'rate_limited',
  'dependency',
  'internal',
] as const;

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

/** HTTP status per category (00 §11). Cross-tenant `forbidden` is answered as 404 by the caller. */
export const HTTP_STATUS: Readonly<Record<ErrorCategory, number>> = {
  validation: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  precondition: 412,
  rate_limited: 429,
  dependency: 503,
  internal: 500,
};

/** `<MODULE>.<REASON>`, e.g. `PAY.HOLD_REQUIRES_CASE` (00 §11). */
export type ErrorCode = `${Uppercase<SchemaName>}.${string}`;

export const ERROR_CODE_PATTERN = /^([A-Z]+)\.([A-Z][A-Z0-9_]*)$/;

export function isErrorCode(value: string): value is ErrorCode {
  const m = ERROR_CODE_PATTERN.exec(value);
  return m !== null && isSchemaName((m[1] ?? '').toLowerCase());
}

export interface AppError {
  readonly code: ErrorCode;
  readonly category: ErrorCategory;
  /** i18n key for the user-facing text (00 §13). */
  readonly messageKey: string;
  /** Field errors or current state; never PII (00 §11, §14). */
  readonly details?: Readonly<Record<string, unknown>>;
  /** `ERR-XXXXXX`, six Crockford characters (00 §11, 26 §4.9). */
  readonly refCode: string;
}

export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never>;
export function ok(): Result<void, never>;
export function ok<T>(value?: T): Result<T | undefined, never> {
  return { ok: true, value };
}

export function err<E = AppError>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is { readonly ok: true; readonly value: T } {
  return result.ok;
}

export interface AppErrorInit {
  code: ErrorCode;
  category: ErrorCategory;
  messageKey?: string;
  details?: Record<string, unknown>;
  /** Supply only when an existing reference must be preserved (for example a replayed result). */
  refCode?: string;
}

/**
 * Builds an AppError. The default message key is `errors.<code>`; the reference code is fresh
 * and random (00 §3.3: references never leak volumes).
 */
export function appError(init: AppErrorInit): AppError {
  if (!isErrorCode(init.code)) throw new TypeError(`Error code ${init.code} is not <MODULE>.<REASON>`);
  return {
    code: init.code,
    category: init.category,
    messageKey: init.messageKey ?? `errors.${init.code}`,
    ...(init.details !== undefined ? { details: init.details } : {}),
    refCode: init.refCode ?? newRefCode('ERR'),
  };
}

export function fail(init: AppErrorInit): Result<never> {
  return err(appError(init));
}

/**
 * Generic reasons raised by the kernel on behalf of a module; module documents name their own
 * reasons in their Commands tables. `INVALID_TRANSITION` follows 33 §7.3.
 */
export const KERNEL_REASONS = {
  inputInvalid: { reason: 'INPUT_INVALID', category: 'validation' },
  unauthenticated: { reason: 'UNAUTHENTICATED', category: 'unauthenticated' },
  forbidden: { reason: 'FORBIDDEN', category: 'forbidden' },
  notFound: { reason: 'NOT_FOUND', category: 'not_found' },
  conflict: { reason: 'CONFLICT', category: 'conflict' },
  invalidTransition: { reason: 'INVALID_TRANSITION', category: 'conflict' },
  rateLimited: { reason: 'RATE_LIMITED', category: 'rate_limited' },
  dependencyUnavailable: { reason: 'DEPENDENCY_UNAVAILABLE', category: 'dependency' },
  internal: { reason: 'INTERNAL', category: 'internal' },
  decisionRecordMissing: { reason: 'DECISION_RECORD_MISSING', category: 'internal' },
  queryNotRegistered: { reason: 'QUERY_NOT_REGISTERED', category: 'internal' },
  outputInvalid: { reason: 'OUTPUT_INVALID', category: 'internal' },
  eventProducerMismatch: { reason: 'EVENT_PRODUCER_MISMATCH', category: 'internal' },
  eventPayloadInvalid: { reason: 'EVENT_PAYLOAD_INVALID', category: 'internal' },
} as const satisfies Record<string, { reason: string; category: ErrorCategory }>;

export type KernelReason = keyof typeof KERNEL_REASONS;

/** A kernel-generic error in a module's namespace, e.g. `kernelError('pay', 'conflict')` → `PAY.CONFLICT`. */
export function kernelError(schema: SchemaName, reason: KernelReason, details?: Record<string, unknown>): AppError {
  const spec = KERNEL_REASONS[reason];
  return appError({
    code: `${errorPrefix(schema)}.${spec.reason}`,
    category: spec.category,
    ...(details !== undefined ? { details } : {}),
  });
}

/** Errors that go to Sentry (33 §8.4): only `internal` and `dependency`. */
export function isReportable(error: AppError): boolean {
  return error.category === 'internal' || error.category === 'dependency';
}

/** RFC 9457 problem details for the lab API (00 §10). */
export function toProblemDetails(error: AppError): {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  ref_code: string;
  details?: Readonly<Record<string, unknown>>;
} {
  return {
    type: `https://pantheonsai.com/errors/${error.code.toLowerCase()}`,
    title: error.messageKey,
    status: HTTP_STATUS[error.category],
    code: error.code,
    ref_code: error.refCode,
    ...(error.details !== undefined ? { details: error.details } : {}),
  };
}
