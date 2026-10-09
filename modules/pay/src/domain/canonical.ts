/**
 * RFC 8785 (JCS) canonical JSON for the values pay hashes (run inputs, wind-down calculations, W-8BEN documents,
 * provider rows). Integers and strings only: money travels as decimal strings, never floats. Keys sort by UTF-16
 * code units, as JCS requires.
 */
export type Canonical = null | boolean | number | string | readonly Canonical[] | { readonly [k: string]: Canonical | undefined };

export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError('canonical JSON has no non-finite numbers');
    if (!Number.isInteger(value)) throw new RangeError('canonical pay JSON carries integers only');
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  throw new TypeError(`cannot canonicalise ${typeof value}`);
}

/** Run approval binds to exactly the reviewed inputs (17 §2.2.5 inputs_sha256): line ids and amounts per item. */
export function runInputsCanonical(items: readonly { practitionerId: string; currency: string; payoutMethodId: string | null; lines: readonly { payLineId: string; amountMinor: bigint; direction: string }[] }[]): string {
  const sorted = [...items]
    .map((i) => ({
      practitioner_id: i.practitionerId,
      currency: i.currency,
      payout_method_id: i.payoutMethodId,
      lines: [...i.lines].sort((a, b) => (a.payLineId < b.payLineId ? -1 : 1)).map((l) => ({ pay_line_id: l.payLineId, amount_minor: l.amountMinor.toString(), direction: l.direction })),
    }))
    .sort((a, b) => (a.practitioner_id + a.currency + (a.payout_method_id ?? '') < b.practitioner_id + b.currency + (b.payout_method_id ?? '') ? -1 : 1));
  return canonicalJson(sorted);
}
