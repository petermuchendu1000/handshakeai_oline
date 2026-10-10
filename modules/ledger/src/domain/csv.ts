/**
 * Publication CSV (20 §4.5 item 2): one row per cell with key, version, scope, period, component, value, unit, n,
 * state, as-of and definition URL; a restatement revision adds `restated_from`. RFC 4180 quoting.
 */

export interface CsvRow {
  readonly metric_key: string;
  readonly version_no: number;
  readonly scope_type: string;
  readonly scope_key: string;
  readonly period_type: string;
  readonly period_start: string;
  readonly period_end: string;
  readonly component: string;
  readonly value: string | null;
  readonly currency: string | null;
  readonly unit: string;
  readonly n: number | null;
  readonly state: string;
  readonly as_of: string;
  readonly definition_url: string;
  readonly restated_from: string | null;
}

export const CSV_COLUMNS: readonly (keyof CsvRow)[] = [
  'metric_key', 'version_no', 'scope_type', 'scope_key', 'period_type', 'period_start', 'period_end', 'component', 'value', 'currency', 'unit', 'n', 'state', 'as_of', 'definition_url', 'restated_from',
];

function cell(v: string | number | null): string {
  if (v === null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly CsvRow[]): string {
  return [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}
