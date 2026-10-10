/**
 * The shared canonical serialiser (20 §2.2 "Canonical JSON"): keys sorted, numbers as decimal strings, one object per
 * value ordered by (metric key, scope_type, scope_key, component, period_start), UTF-8, no whitespace. Freeze,
 * publication and verification all hash through this one function (LED-4, LED-11).
 */

export type CanonicalValue = string | number | bigint | boolean | null | readonly CanonicalValue[] | { readonly [k: string]: CanonicalValue | undefined };

function encode(value: CanonicalValue | undefined): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('canonical JSON: non-finite number');
    return JSON.stringify(String(value));
  }
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => encode(v as CanonicalValue)).join(',')}]`;
  const obj = value as { readonly [k: string]: CanonicalValue | undefined };
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${encode(obj[k])}`).join(',')}}`;
}

export function canonicalJson(value: CanonicalValue): string {
  return encode(value);
}

export interface SnapshotCell {
  readonly metric_key: string;
  readonly scope_type: string;
  readonly scope_key: string;
  readonly component: string;
  readonly period_start: string;
  readonly [k: string]: CanonicalValue | undefined;
}

export function sortCells<T extends SnapshotCell>(cells: readonly T[]): T[] {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...cells].sort(
    (a, b) => cmp(a.metric_key, b.metric_key) || cmp(a.scope_type, b.scope_type) || cmp(a.scope_key, b.scope_key) || cmp(a.component, b.component) || cmp(a.period_start, b.period_start),
  );
}

/** Canonical JSON of a snapshot: the ordered array of cells. */
export function canonicalSnapshot(cells: readonly SnapshotCell[]): string {
  return canonicalJson(sortCells(cells) as unknown as CanonicalValue);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
