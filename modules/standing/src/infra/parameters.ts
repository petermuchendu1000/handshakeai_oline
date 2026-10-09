/** Parameter reads for Standing commands and queries: numbers only, failing closed with PLATFORM.PARAMETER_MISSING. */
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

/** A parameter read with its version reference (`<key>@v<n>`), for clocks that record which version set them. */
export async function readNumberWithVersion(ctx: Ctx, key: string): Promise<Result<{ value: number; ref: string }>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
  return ok({ value, ref: `${key}@v${resolved.value.versionNo}` });
}

/** A text-array parameter (e.g. `C4.permitted_interim_scopes`). */
export async function readTextList(ctx: Ctx, key: string): Promise<Result<string[]>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return Array.isArray(value) && value.every((v) => typeof v === 'string') ? ok(value as string[]) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}
