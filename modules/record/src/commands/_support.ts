/**
 * Shared predicates and helpers for 19's commands (19 §6.1 role × action matrix). Row-level checks are RLS plus the
 * WHERE clauses in infra/; these are the actor-level gates.
 */
import { fail, formatTypedId, hasStaffRole, ok, type ActorContext, type CommandContext, type Result, type StaffRole } from '@pantheons/kernel';
import { numberParameterOf } from '../infra/parameters';

export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined;
}

export function isLabMember(actor: ActorContext): boolean {
  return actor.kind === 'lab_member' && actor.userId !== null && actor.labOrgId !== undefined;
}

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && roles.some((r) => hasStaffRole(actor, r));
}

export function isAnySystem(actor: ActorContext): boolean {
  return actor.kind === 'system' && actor.userId === null;
}

/** The practitioner id of a practitioner actor (authorize guarantees it). */
export function ownPractitionerId(ctx: Pick<CommandContext, 'actor'>): string {
  return ctx.actor.practitionerId as string;
}

export const typed = {
  entry: (id: string) => formatTypedId('rec', id),
  letter: (id: string) => formatTypedId('ltr', id),
  request: (id: string) => formatTypedId('lrq', id),
  application: (id: string) => formatTypedId('pra', id),
  assignment: (id: string) => formatTypedId('lvl', id),
  criteria: (id: string) => formatTypedId('lcv', id),
  description: (id: string) => formatTypedId('rds', id),
  link: (id: string) => formatTypedId('shl', id),
  snapshot: (id: string) => formatTypedId('rsp', id),
  code: (id: string) => formatTypedId('vfc', id),
  practitioner: (id: string) => formatTypedId('prc', id),
  field: (id: string) => formatTypedId('fld', id),
  engagement: (id: string) => formatTypedId('eng', id),
  user: (id: string) => formatTypedId('usr', id),
  dr: (id: string) => formatTypedId('dcr', id),
};

/** Reads an integer parameter (00 §12.3); a missing one fails the command closed. */
export function param(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<Result<number>> {
  return numberParameterOf(ctx, key);
}

/** Runs several parameter reads and returns the first failure, else the values in order. */
export async function params<K extends string>(ctx: Pick<CommandContext, 'getParameter' | 'now'>, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const r = await numberParameterOf(ctx, k);
    if (!r.ok) return r;
    out[k] = r.value;
  }
  return ok(out);
}

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`unexpected failure ${result.error.code}`);
  return result.value;
}

export { fail, ok };
