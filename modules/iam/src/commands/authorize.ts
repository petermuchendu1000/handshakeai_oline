/** Shared authorisation predicates for IAM commands and queries (10 §6.1 "own" cells). */
import type { ActorContext } from '@pantheons/kernel';

/** A person acting on their own account in a live session: practitioner, lab member or staff. */
export function isSignedIn(actor: ActorContext): boolean {
  return (actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff') && actor.userId !== null && actor.sessionId !== undefined;
}
