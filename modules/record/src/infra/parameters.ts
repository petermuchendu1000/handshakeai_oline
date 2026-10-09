/** Numeric parameters through `ctx.getParameter(key, ctx.now)` (00 §12.3); never literals. */
import { fail, ok, type ParameterReader, type Instant, type Result } from '@pantheons/kernel';

export async function numberParameterOf(ctx: { getParameter: ParameterReader['getParameter']; now: Instant }, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_a_number' } });
  }
  return ok(value);
}
