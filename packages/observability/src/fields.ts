/**
 * Typed log fields (33 §8.2, 00 §14, DV8): typed IDs, pseudonyms, reference codes, enums, numbers,
 * booleans and ISO instants. There is no free-text field: every string field has a pattern, and a
 * value that does not match is dropped from the line and named in `rejected_fields`.
 */
import { PREFIXES } from '@pantheons/kernel';

/** The closed list of log events (33 §8.2). Add a name here before logging it. */
export const LOG_EVENTS = [
  'request.completed',
  'command.completed',
  'command.failed',
  'query.slow',
  'job.run.started',
  'job.run.finished',
  'event.delivered',
  'event.deferred',
  'event.failed',
  'webhook.received',
  'provider.call',
  'auth.denied',
  'config.invalid',
  'security.denied',
] as const;
export type LogEvent = (typeof LOG_EVENTS)[number];

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const PREFIX_ALT = [...PREFIXES.keys()].join('|');
const TYPED_ID = new RegExp(`^(?:${PREFIX_ALT})_[0-9A-HJKMNP-TV-Z]{26}$`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SNAKE = /^[a-z][a-z0-9_]*$/;
const QUALIFIED = /^[a-z]+\.[A-Za-z0-9_.]+$/;
const ERROR_CODE = /^[A-Z]+\.[A-Z][A-Z0-9_]*$/;
const REF_CODE = /^[A-Z]{2,3}-[0-9A-HJKMNP-TV-Z]{6}$/;
const PSEUDONYM = /^(?:P|RF)-[0-9A-HJKMNP-TV-Z]{4}$/;
const PAGE_ID = /^[MELWAS]-\d{2}(?:\.\d+)?$/;
/** A route pattern such as `/pay/runs/[id]`: never a raw URL, never a query string (33 §8.2). */
const ROUTE = /^\/[A-Za-z0-9_\-/[\].()]*$/;
const RELEASE = /^[0-9a-f]{7,40}$|^local$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const PROVIDER_REQUEST_ID = /^[A-Za-z0-9_\-:.]{1,128}$/;

export type FieldRule = 'typedIdOrUuid' | 'uuid' | 'snake' | 'qualified' | 'errorCode' | 'refCode' | 'pageId' | 'route' | 'release' | 'instant' | 'pseudonym' | 'opaqueId';

const RULES: Readonly<Record<FieldRule, (v: string) => boolean>> = {
  typedIdOrUuid: (v) => TYPED_ID.test(v) || UUID.test(v),
  uuid: (v) => UUID.test(v),
  snake: (v) => SNAKE.test(v),
  qualified: (v) => QUALIFIED.test(v),
  errorCode: (v) => ERROR_CODE.test(v),
  refCode: (v) => REF_CODE.test(v),
  pageId: (v) => PAGE_ID.test(v),
  route: (v) => ROUTE.test(v) && !v.includes('?'),
  release: (v) => RELEASE.test(v),
  instant: (v) => INSTANT.test(v),
  pseudonym: (v) => PSEUDONYM.test(v),
  opaqueId: (v) => PROVIDER_REQUEST_ID.test(v),
};

/** String fields and their rule. Numbers and booleans are always allowed for the numeric/boolean fields below. */
export const STRING_FIELDS = {
  service: 'snake',
  env: 'snake',
  release: 'release',
  correlation_id: 'uuid',
  causation_id: 'uuid',
  surface: 'snake',
  page_id: 'pageId',
  route: 'route',
  actor_kind: 'snake',
  actor_id: 'typedIdOrUuid',
  tenant_id: 'typedIdOrUuid',
  practitioner_id: 'typedIdOrUuid',
  pseudonym: 'pseudonym',
  command: 'qualified',
  query: 'qualified',
  job: 'qualified',
  consumer: 'qualified',
  event_type: 'qualified',
  event_id: 'typedIdOrUuid',
  aggregate_id: 'typedIdOrUuid',
  outcome: 'snake',
  error_code: 'errorCode',
  error_category: 'snake',
  ref_code: 'refCode',
  provider: 'snake',
  operation: 'snake',
  provider_request_id: 'opaqueId',
  method: 'snake',
  queue: 'qualified',
  reason: 'snake',
  at: 'instant',
} as const satisfies Record<string, FieldRule>;

export const NUMBER_FIELDS = ['duration_ms', 'db_ms', 'status', 'attempt', 'count', 'lag_seconds', 'batch_size'] as const;
export const BOOLEAN_FIELDS = ['sampled', 'retryable'] as const;

export type StringFieldName = keyof typeof STRING_FIELDS;
export type NumberFieldName = (typeof NUMBER_FIELDS)[number];
export type BooleanFieldName = (typeof BOOLEAN_FIELDS)[number];

/** The only shape a log call accepts (pantheons/no-free-text-log, 33 §2.5). */
export type LogFields = { readonly [K in StringFieldName]?: string | null } & { readonly [K in NumberFieldName]?: number } & {
  readonly [K in BooleanFieldName]?: boolean;
};

const NUMBER_SET: ReadonlySet<string> = new Set(NUMBER_FIELDS);
const BOOLEAN_SET: ReadonlySet<string> = new Set(BOOLEAN_FIELDS);

/** Keeps only values that satisfy their field rule; returns the clean fields and the names it dropped. */
export function sanitiseFields(fields: Readonly<Record<string, unknown>>): { clean: Record<string, string | number | boolean | null>; rejected: string[] } {
  const clean: Record<string, string | number | boolean | null> = {};
  const rejected: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (key in STRING_FIELDS) {
      const rule = STRING_FIELDS[key as StringFieldName];
      if (value === null) clean[key] = null;
      else if (typeof value === 'string' && RULES[rule](value)) clean[key] = value;
      else rejected.push(key);
    } else if (NUMBER_SET.has(key)) {
      if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value;
      else rejected.push(key);
    } else if (BOOLEAN_SET.has(key)) {
      if (typeof value === 'boolean') clean[key] = value;
      else rejected.push(key);
    } else {
      rejected.push(key);
    }
  }
  return { clean, rejected };
}
