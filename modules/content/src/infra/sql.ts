/** Shared SQL helpers for 23's infra: the driver handle and value conversions. */
import { sqlOf, type TransactionSql } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export function sql(tx: DbTransaction): TransactionSql {
  return sqlOf(tx);
}

export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function isoRequired(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function day(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

export function dayRequired(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

/** numeric columns come back as strings from postgres.js; keep them as decimal strings (00 §7.1). */
export function dec(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

export function int(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

export function jsonObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function jsonArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function textArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v)) : [];
}
