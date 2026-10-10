/** Parameter reads (00 §12.3), failing closed with PLATFORM.PARAMETER_MISSING; `versionRef` names the version a clock used. */
import { fail, ok, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';

type Ctx = { readonly getParameter: ParameterReader['getParameter']; readonly now: Instant };

export async function readNumber(ctx: Ctx, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export async function readNumbers<const K extends string>(ctx: Ctx, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const value = await readNumber(ctx, key);
    if (!value.ok) return value;
    out[key] = value.value;
  }
  return ok(out);
}

export async function readText(ctx: Ctx, key: string): Promise<Result<string>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'string' ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export async function readNumberWithRef(ctx: Ctx, key: string): Promise<Result<{ value: number; versionRef: string }>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) ? ok({ value, versionRef: `${key}@${resolved.value.versionNo}` }) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export async function readBoolean(ctx: Ctx, key: string, fallback: boolean): Promise<boolean> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  return resolved.ok && typeof resolved.value.value === 'boolean' ? resolved.value.value : fallback;
}
