/** Parameter reads for IAM commands and queries: numbers only, failing closed with PLATFORM.PARAMETER_MISSING. */
import { fail, ok, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';

export async function readNumber(ctx: { readonly getParameter: ParameterReader['getParameter']; readonly now: Instant }, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

/** Several numeric parameters at once; the first missing one fails the whole read. */
export async function readNumbers<const K extends string>(
  ctx: { readonly getParameter: ParameterReader['getParameter']; readonly now: Instant },
  keys: readonly K[],
): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const value = await readNumber(ctx, key);
    if (!value.ok) return value;
    out[key] = value.value;
  }
  return ok(out);
}
