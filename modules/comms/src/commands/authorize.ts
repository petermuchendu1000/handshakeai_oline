/** Actor predicates for 22's commands and queries (22 §6.1). Row-level checks are RLS plus the statements. */
import { isSystem, type ActorContext } from '@pantheons/kernel';

export function isSignedIn(actor: ActorContext): boolean {
  return (actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff') && actor.userId !== null;
}

export function hasAnyStaffRole(actor: ActorContext, roles: readonly string[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && (actor.staffRoles ?? []).some((r) => roles.includes(r));
}

/** A-30 editors and approvers (22 §6.1). */
export const TEMPLATE_READERS = ['comms_editor', 'content_designer', 'legal_approver', 'support_agent'] as const;
export const TEMPLATE_AUTHORS = ['comms_editor', 'content_designer'] as const;
export const TEMPLATE_APPROVERS = ['comms_editor', 'legal_approver'] as const;
export const COMMS_READERS = ['comms_editor', 'legal_approver', 'support_agent'] as const;

export function isLabMember(actor: ActorContext): boolean {
  return actor.kind === 'lab_member' && actor.userId !== null && actor.labOrgId !== undefined;
}

/** Any system actor of a comms job or consumer. */
export function isCommsSystem(actor: ActorContext, job?: string): boolean {
  return isSystem(actor) && (job === undefined ? (actor.job ?? '').startsWith('comms.') : actor.job === job);
}

/** The shell an actor's in-app items belong to (E-55 `audience_host`). */
export function hostOf(actor: ActorContext): 'app' | 'labs' | 'ops' {
  return actor.kind === 'lab_member' ? 'labs' : actor.kind === 'staff' ? 'ops' : 'app';
}
