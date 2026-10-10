/** Actor predicates for 24's commands (24 §6.1). Row-level scope checks run in the handlers and in RLS. */
import { isSystem, type ActorContext } from '@pantheons/kernel';

export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined;
}

export function isLabMember(actor: ActorContext): boolean {
  return actor.kind === 'lab_member' && actor.userId !== null && actor.labOrgId !== undefined;
}

export function isStaff(actor: ActorContext): boolean {
  return actor.kind === 'staff' && actor.userId !== null;
}

export function hasRole(actor: ActorContext, roles: readonly string[]): boolean {
  return isStaff(actor) && (actor.staffRoles ?? []).some((r) => roles.includes(r));
}

export function isSupportSystem(actor: ActorContext, job?: string): boolean {
  return isSystem(actor) && (job === undefined ? (actor.job ?? '').startsWith('support.') : actor.job === job);
}

export function isSignedIn(actor: ActorContext): boolean {
  return isPractitioner(actor) || isLabMember(actor) || isStaff(actor);
}

/** E-53 needs aal2 except routes that allow aal1 (S-04 lost device). Checked in the handler with the route. */
export function aalOk(actor: ActorContext, allowsAal1: boolean): boolean {
  return allowsAal1 || actor.kind !== 'practitioner' || actor.aal === 'aal2';
}

export const STAFF_ROLE_LABELS: Readonly<Record<string, string>> = {
  support_agent: 'Support', practitioner_advocate: 'Practitioner Advocate', delivery_lead: 'Delivery lead', finance_preparer: 'Finance',
  finance_approver: 'Finance', security_admin: 'Security', content_designer: 'Content', data_owner: 'Data protection', legal_approver: 'Legal',
};

export function roleLabelOf(actor: ActorContext): string {
  for (const r of actor.staffRoles ?? []) if (STAFF_ROLE_LABELS[r]) return STAFF_ROLE_LABELS[r] as string;
  return 'Support';
}
