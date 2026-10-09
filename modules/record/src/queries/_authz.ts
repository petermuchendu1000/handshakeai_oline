/** Actor gates for 19's queries (19 §6.1). Row visibility is RLS. */
import type { ActorContext } from '@pantheons/kernel';

export const isPractitionerActor = (a: ActorContext) => a.kind === 'practitioner' && a.practitionerId !== undefined;
export const isStaffActor = (a: ActorContext) => a.kind === 'staff';
export const anyone = () => true;
