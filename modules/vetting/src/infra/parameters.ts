/**
 * Parameter and flag reads for vetting (00 §12.3, ADR-0029). Every N value is read at the command's instant;
 * a missing parameter fails closed with PLATFORM.PARAMETER_MISSING. Commitment parameters (`C1.…`, `C4.…`,
 * `C10.…`, `C15.…`) are 25's and fail closed until 25 wires its reader.
 */
import { fail, ok, type FlagsClient, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';
import type { z } from 'zod';

interface ParamCtx {
  readonly getParameter: ParameterReader['getParameter'];
  readonly now: Instant;
}

export async function readNumber(ctx: ParamCtx, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

/** A number and the version reference a clock records (`<key>@v<version>`). */
export async function readNumberWithVersion(ctx: ParamCtx, key: string): Promise<Result<{ value: number; ref: string }>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
  return ok({ value, ref: `${key}@v${resolved.value.versionNo}` });
}

export async function readNumbers<const K extends string>(ctx: ParamCtx, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const value = await readNumber(ctx, key);
    if (!value.ok) return value;
    out[key] = value.value;
  }
  return ok(out);
}

export async function readJson<S extends z.ZodType>(ctx: ParamCtx, key: string, schema: S): Promise<Result<z.output<S>>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const parsed = schema.safeParse(resolved.value.value);
  return parsed.success ? ok(parsed.data) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'invalid_value' } });
}

export const VETTING_FLAGS = ['vetting.ai_assist', 'vetting.ai_screening', 'vetting.screening_conversations'] as const;
export type VettingFlag = (typeof VETTING_FLAGS)[number];

/** Flags are off unless the platform evaluates them on (their documented default, 12 §7). */
export async function flagOn(flags: FlagsClient, key: VettingFlag): Promise<boolean> {
  try {
    const values = await flags.evaluate([key]);
    return values[key] === true;
  } catch {
    return false;
  }
}
