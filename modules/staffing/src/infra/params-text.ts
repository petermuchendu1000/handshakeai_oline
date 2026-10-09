/** Text parameters (00 §12.3), failing closed with PLATFORM.PARAMETER_MISSING. */
import { fail, ok, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';

export async function readText(ctx: { readonly getParameter: ParameterReader['getParameter']; readonly now: Instant }, key: string): Promise<Result<string>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'string' && value.length > 0 ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}
