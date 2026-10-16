/**
 * Shared command helpers: typed IDs for event payloads, operational parameters (00 §12.3, fail closed with
 * PLATFORM.PARAMETER_MISSING), and standard results.
 */
import { fail, formatTypedId, ok, toUuid, type CommandContext, type Result, type TypedIdPrefix } from '@pantheons/kernel';
import { QUALITY_ERRORS, type QualityErrorName } from '../domain/errors';

/** Nil UUID: marks "no engagement" in event payloads whose contract still requires the field (reported). */
export const NO_ENGAGEMENT = '00000000-0000-0000-0000-000000000000';

export const tid = <P extends TypedIdPrefix>(prefix: P, uuid: string | null | undefined): string => formatTypedId(prefix, uuid ?? NO_ENGAGEMENT);
export const plain = (id: string): string => toUuid(id);

/**
 * A Decision Record reason code in the only shape `standing.record_decision` resolves: `FAMILY/code`.
 *
 * The function splits `reasonCode` on '/' and looks the family and the code up separately in the published
 * taxonomy (`20261008200100_standing_create_kernel_commands.sql` step 2), then checks the family against the
 * action's `allowed_families`. Every reason code in this module was BARE — `publish`, `qualified`, `upheld`,
 * `field_match`, `no_substitution_found` — so each resolved to a family of that name and the EMPTY code, matched
 * nothing, and the command failed `STANDING.REASON_CODE_NOT_CURRENT`: eight of 16's consequential commands could
 * not write at all, among them publishing a gold set version, publishing an agreement method, qualifying a
 * referee and deciding a challenge. The codes were right and published; only the prefix was missing.
 *
 * The family is taken from the ACTION rather than passed, because for every one of 16's actions the catalogue's
 * `allowed_families` is exactly the action's own prefix (verified against `standing.decision_action_types`), so
 * a second argument could only ever disagree with the row. This is the `` `PAY-HOLD/${input.reasonCode}` ``
 * pattern 17, 13, 24 and 18 already use, with the family read off the action instead of repeated.
 */
export const reasonIn = (action: string, code: string): string => `${action.split('/')[0] ?? ''}/${code}`;

export function qfail(name: QualityErrorName, details?: Record<string, unknown>): Result<never> {
  const spec = QUALITY_ERRORS[name];
  return fail({ code: spec.code, category: spec.category, ...(details ? { details } : {}) });
}

export async function param(ctx: CommandContext | { getParameter: CommandContext['getParameter']; now: string }, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now as never);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_a_number' } });
  return ok(value);
}

export async function params<K extends string>(ctx: CommandContext | { getParameter: CommandContext['getParameter']; now: string }, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const r = await param(ctx, key);
    if (!r.ok) return r;
    out[key] = r.value;
  }
  return ok(out);
}

/** A parameter with its version reference (`key@vN`) for clocks and snapshots. */
export async function paramWithRef(ctx: CommandContext, key: string): Promise<Result<{ value: number; ref: string }>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number') return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
  return ok({ value, ref: `${key}@v${resolved.value.versionNo}` });
}

export const addDays = (isoInstant: string, days: number): string => new Date(new Date(isoInstant).getTime() + days * 86400000).toISOString();
export const addMinutes = (isoInstant: string, minutes: number): string => new Date(new Date(isoInstant).getTime() + minutes * 60000).toISOString();
export const addHours = (isoInstant: string, hours: number): string => new Date(new Date(isoInstant).getTime() + hours * 3600000).toISOString();
