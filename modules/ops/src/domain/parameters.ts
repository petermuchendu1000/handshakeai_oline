/**
 * Commitment parameters (25 §2.2.24, §3.11, §4.8; 00 §12.3; OTS-12). Value validation mirrors the database check
 * `ops.parameter_value_valid`; `is_weakening` is computed here; weakening changes take effect no earlier than the
 * notice period. Pure.
 */

export const VALUE_TYPES = ['integer', 'business_days', 'calendar_days', 'hours', 'minutes', 'seconds', 'bps', 'money', 'enum', 'list', 'text'] as const;
export type ValueType = (typeof VALUE_TYPES)[number];

const NUMERIC: ReadonlySet<ValueType> = new Set(['integer', 'business_days', 'calendar_days', 'hours', 'minutes', 'seconds', 'bps']);

export const PARAMETER_KEY_PATTERN = /^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$/;

export function commitmentCodeOf(key: string): string {
  return key.split('.')[0] ?? '';
}

export function isValidValue(value: unknown, type: ValueType, allowed: unknown): boolean {
  if (NUMERIC.has(type)) return typeof value === 'number' && Number.isInteger(value) && value >= 0;
  if (type === 'money') {
    const v = value as { amount_minor?: unknown; currency?: unknown } | null;
    return typeof v === 'object' && v !== null && typeof v.amount_minor === 'string' && /^[0-9]+$/.test(v.amount_minor) && typeof v.currency === 'string' && /^[A-Z]{3}$/.test(v.currency);
  }
  if (type === 'enum') return typeof value === 'string' && Array.isArray(allowed) && allowed.includes(value);
  if (type === 'list') {
    if (!Array.isArray(value)) return false;
    if (allowed === null || allowed === undefined) return true;
    return Array.isArray(allowed) && value.every((x) => allowed.some((a) => JSON.stringify(a) === JSON.stringify(x)));
  }
  if (type === 'text') return typeof value === 'string';
  return false;
}

/**
 * Whether a protection gets smaller for practitioners. For numeric keys that name a minimum, a grace, a count of
 * sessions or a notice, a lower value is weaker; for every other numeric key (SLAs, windows, caps, hours) a higher
 * value is weaker. [decided in build] Any change of a non-numeric value counts as weakening, so it carries the notice
 * period (the conservative reading of "lowers a protection").
 */
export function isWeakening(key: string, type: ValueType, previous: unknown, next: unknown): boolean {
  if (previous === undefined) return false;
  if (NUMERIC.has(type) && typeof previous === 'number' && typeof next === 'number') {
    const lowerIsWeaker = /(^|[._])(min|minimum|grace|sessions_offered|notice_days|wind_down)/.test(key.split('.').slice(1).join('.'));
    return lowerIsWeaker ? next < previous : next > previous;
  }
  return JSON.stringify(previous) !== JSON.stringify(next);
}

export interface EffectiveFromCheck {
  readonly ok: boolean;
  readonly earliestMs: number;
}

/** §3.11 / §4.8 item 1: never in the past; weakening changes no earlier than now + notice days. */
export function checkEffectiveFrom(input: { readonly nowMs: number; readonly effectiveFromMs: number; readonly weakening: boolean; readonly noticeDays: number }): EffectiveFromCheck {
  const earliestMs = input.weakening ? input.nowMs + input.noticeDays * 86_400_000 : input.nowMs;
  return { ok: input.effectiveFromMs >= earliestMs, earliestMs };
}

/** C5.fraud_approver_roles: a list of `{role, max_amount_minor?}` or plain role names (build default, 35 R-108). */
export function fraudApproverRoles(value: unknown, amountMinor: bigint): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') out.push(entry);
    else if (entry && typeof entry === 'object' && typeof (entry as { role?: unknown }).role === 'string') {
      const e = entry as { role: string; max_amount_minor?: unknown };
      const cap = typeof e.max_amount_minor === 'string' && /^[0-9]+$/.test(e.max_amount_minor) ? BigInt(e.max_amount_minor) : null;
      if (cap === null || amountMinor <= cap) out.push(e.role);
    }
  }
  return [...new Set(out)];
}

/** C4.investigation_disclosure_mode for a case type (list of `{case_type, mode}`); null when unset. */
export function disclosureModeFor(value: unknown, caseType: string): 'at_opening' | 'at_proposal' | null {
  if (!Array.isArray(value)) return null;
  const hit = value.find((x) => x && typeof x === 'object' && (x as { case_type?: unknown }).case_type === caseType) as { mode?: unknown } | undefined;
  return hit?.mode === 'at_opening' || hit?.mode === 'at_proposal' ? hit.mode : null;
}
