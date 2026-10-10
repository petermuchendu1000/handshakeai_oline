/** Shared SQL helpers for 20's infra: the driver handle and value conversions. */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export function sql(tx: DbTransaction): TransactionSql {
  return sqlOf(tx);
}

export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function day(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

/** bigint / numeric columns come back as strings from postgres.js; keep them as decimal strings. */
export function str(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}
