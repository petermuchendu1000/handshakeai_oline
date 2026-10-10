/**
 * Shared command helpers for Delivery. No command is consequential under 00 §12.1 (none changes a practitioner's
 * access, money, level, record, terms or notice), so commands write `platform.audit_log` (mirrored to L-19), never
 * Decision Records (21 §5.1). Parameters fail closed with PLATFORM.PARAMETER_MISSING.
 */
import { fail, formatTypedId, ok, toUuid, type CommandContext, type Result, type TypedIdPrefix } from '@pantheons/kernel';
import { DELIVERY_ERRORS, type DeliveryErrorName } from '../domain/errors';

export const tid = <P extends TypedIdPrefix>(prefix: P, uuid: string): string => formatTypedId(prefix, uuid);
export const plain = (id: string): string => toUuid(id);

export function dfail(name: DeliveryErrorName, details?: Record<string, unknown>): Result<never> {
  const spec = DELIVERY_ERRORS[name];
  return fail({ code: spec.code, category: spec.category, ...(details ? { details } : {}) });
}

export async function param(ctx: CommandContext, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
  return ok(value);
}

export async function params<K extends string>(ctx: CommandContext, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const r = await param(ctx, key);
    if (!r.ok) return r;
    out[key] = r.value;
  }
  return ok(out);
}

export const addDaysInstant = (iso: string, days: number): string => new Date(new Date(iso).getTime() + days * 86400000).toISOString();
