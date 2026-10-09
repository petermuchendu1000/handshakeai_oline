/** Shared authorisation predicates for Standing commands and queries (18 §6.1). */
import { hasStaffRole, type ActorContext, type StaffRole } from '@pantheons/kernel';

export function isSignedIn(actor: ActorContext): boolean {
  return (actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff') && actor.userId !== null && actor.sessionId !== undefined;
}

/** A signed-in practitioner acting on their own Standing. */
export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.practitionerId !== undefined && isSignedIn(actor);
}

export function isStaffWith(actor: ActorContext, ...roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && isSignedIn(actor) && roles.some((r) => hasStaffRole(actor, r));
}

/** 35 R-115(c): who may call VerifyChainDay. */
export const CHAIN_READERS: readonly StaffRole[] = ['security_admin', 'legal_approver', 'external_auditor', 'appeals_lead'];
