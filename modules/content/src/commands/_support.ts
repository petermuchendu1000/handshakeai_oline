/**
 * Shared predicates and helpers for 23's commands (23 §6.1 role × action matrix). Row-level checks are RLS plus the
 * WHERE clauses in `infra/`; these are the actor-level gates.
 */
import { fail, formatTypedId, hasStaffRole, ok, type ActorContext, type CommandContext, type Result, type StaffRole } from '@pantheons/kernel';
import { CONTENT_ERRORS } from '../domain/errors';

export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined && actor.practitionerId !== null;
}

export function isLabMember(actor: ActorContext): boolean {
  return actor.kind === 'lab_member' && actor.userId !== null && actor.labOrgId !== undefined && actor.labOrgId !== null;
}

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && roles.some((r) => hasStaffRole(actor, r));
}

export function isAnySystem(actor: ActorContext): boolean {
  return actor.kind === 'system' && actor.userId === null;
}

export function isSystemJob(actor: ActorContext, job: string): boolean {
  return actor.kind === 'system' && actor.job === job;
}

/** Anyone, including anonymous visitors: public forms (press, subscribe, feedback, prospect document requests). */
export function isAnyone(): boolean {
  return true;
}

export const typed = {
  document: (id: string) => formatTypedId('doc', id),
  version: (id: string) => formatTypedId('dcv', id),
  legalDocument: (id: string) => formatTypedId('lgd', id),
  legalVersion: (id: string) => formatTypedId('lgv', id),
  acceptance: (id: string) => formatTypedId('lga', id),
  gate: (id: string) => formatTypedId('gat', id),
  consent: (id: string) => formatTypedId('cns', id),
  media: (id: string) => formatTypedId('med', id),
  benchmark: (id: string) => formatTypedId('bmk', id),
  benchmarkVersion: (id: string) => formatTypedId('bmv', id),
  benchmarkResult: (id: string) => formatTypedId('bmr', id),
  diligence: (id: string) => formatTypedId('dil', id),
  documentRequest: (id: string) => formatTypedId('drq', id),
  pressRequest: (id: string) => formatTypedId('prq', id),
  subscription: (id: string) => formatTypedId('ups', id),
  practitioner: (id: string) => formatTypedId('prc', id),
  labOrg: (id: string) => formatTypedId('lab', id),
  field: (id: string) => formatTypedId('fld', id),
  user: (id: string) => formatTypedId('usr', id),
  dr: (id: string) => formatTypedId('dcr', id),
};

/** Reads a numeric parameter (00 §12.3); a missing one fails the command closed. */
export async function param(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_a_number' } });
  }
  return ok(value);
}

/**
 * The commitment parameter 25 owns, falling back to 23's stopgap while it is not yet in force (00 §12.3).
 *
 * `C19.terms_change_notice_days` is the contracted value and the one A-27 approves. It is seeded `proposed`, and
 * `getParameter` fails closed on a proposed parameter, so reading it alone would make every legal publication
 * impossible until 25 signs it off. 23 therefore seeds `content.terms_change_notice_days` with the SAME value
 * (30 days, the period S-13 publishes) and reads it only when the commitment parameter is not yet readable.
 *
 * The fallback is explicit on purpose: the day A-27 marks C19's parameter current, the commitment value starts
 * winning here with no code change — the approval becomes a configuration event. Until then the two values must
 * not drift; changing one without the other is recorded as a known bug in 23 §4.4 and cross-referenced in 25.
 */
export async function commitmentParam(
  ctx: Pick<CommandContext, 'getParameter' | 'now'>,
  commitmentKey: string,
  stopgapKey: string,
): Promise<Result<number>> {
  const contracted = await param(ctx, commitmentKey);
  if (contracted.ok) return contracted;
  return param(ctx, stopgapKey);
}

export async function params<K extends string>(ctx: Pick<CommandContext, 'getParameter' | 'now'>, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const r = await param(ctx, k);
    if (!r.ok) return r;
    out[k] = r.value;
  }
  return ok(out);
}

export { CONTENT_ERRORS, fail, ok };
