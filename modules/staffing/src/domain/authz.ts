/**
 * Actor-level authorisation for staffing commands and queries (14 §6.1). Row-level scoping (the staff grant's
 * client scope, the lab permission on the row's tenant, the practitioner's own rows) is checked again in the
 * handler through the database helpers (`app.staff_can`, `app.has_lab_permission`) and RLS.
 */
import { hasStaffRole, type ActorContext, type StaffRole } from '@pantheons/kernel';

export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined;
}

export function isLabMember(actor: ActorContext): boolean {
  return actor.kind === 'lab_member' && actor.userId !== null && actor.labOrgId !== undefined;
}

export function isStaffIn(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return roles.some((r) => hasStaffRole(actor, r));
}

/** Jobs and event consumers run as `system` with `job = <schema>.<name>` (37 §6–§7). */
export function isSystemActor(actor: ActorContext): boolean {
  return actor.kind === 'system' && actor.userId === null && actor.job !== undefined;
}

export function isAnonymous(actor: ActorContext): boolean {
  return actor.kind === 'anonymous';
}

export const either =
  (...preds: ((a: ActorContext) => boolean)[]) =>
  (actor: ActorContext): boolean =>
    preds.some((p) => p(actor));

export const staff =
  (...roles: StaffRole[]) =>
  (actor: ActorContext): boolean =>
    isStaffIn(actor, roles);
