/**
 * Row helpers for vetting SQL: postgres.js returns snake_case keys, `Date` for timestamps and `bigint` for int8.
 * `camelRow` converts keys and turns timestamps into canonical instants; civil dates are selected as `::text` by the
 * repos so no time zone is involved (00 §7.2).
 */
import { sqlOf } from '@pantheons/db';
import { instantFromEpochMs, type DbTransaction, type Instant } from '@pantheons/kernel';

type CamelCase<S extends string> = S extends `${infer H}_${infer T}` ? `${H}${Capitalize<CamelCase<T>>}` : S;
export type Camel<T> = { [K in keyof T as K extends string ? CamelCase<K> : K]: T[K] extends Date ? Instant : T[K] extends Date | null ? Instant | null : T[K] };

export function camelRow<T extends Record<string, unknown>>(row: T): Camel<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = v instanceof Date ? instantFromEpochMs(v.getTime()) : v;
  }
  return out as Camel<T>;
}

export function at(d: Date | null): Instant | null {
  return d === null ? null : instantFromEpochMs(d.getTime());
}

export const sql = sqlOf;

/** `app_retention` for erasers and retention jobs (00 §5.2; system actors only, enforced by @pantheons/db). */
export async function asRetention<T>(tx: DbTransaction, fn: (retention: DbTransaction) => Promise<T>): Promise<T> {
  const pg = tx as unknown as { asRetention?: (f: (r: DbTransaction) => Promise<T>) => Promise<T> };
  if (typeof pg.asRetention !== 'function') throw new Error('app_retention is not available on this transaction');
  return pg.asRetention(fn);
}
