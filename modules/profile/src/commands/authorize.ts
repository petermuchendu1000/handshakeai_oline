/** Shared authorisation for profile commands and queries (11 §6.1). Row-level checks are RLS plus the WHERE clause. */
import { hasStaffRole, isSystem, type ActorContext, type StaffRole } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

/** A practitioner acting on their own profile in a live session ("own" cells). */
export function isOwnPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined && actor.sessionId !== undefined;
}

export function isStaffWith(...roles: StaffRole[]) {
  return (actor: ActorContext): boolean => actor.kind === 'staff' && roles.some((r) => hasStaffRole(actor, r));
}

export function isSystemOrOwn(job?: string) {
  return (actor: ActorContext): boolean => isSystem(actor, job) || isOwnPractitioner(actor);
}

/** `app.staff_can(permission, null, field)` as the request actor (grants, aal2, field scope, 00 §5.4). */
export async function staffCan(tx: DbTransaction, permission: string, fieldId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, null, ${fieldId}::uuid) as ok`;
  return Boolean(rows[0]?.ok);
}

/** A staff member who is also the practitioner can never act on their own rows (00 §5.1, 11 §6.1). */
export async function isOwnRowsOfStaff(tx: DbTransaction, staffUserId: string, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ own: boolean }[]>`select app.practitioner_id_for_user(${staffUserId}) = ${practitionerId}::uuid as own`;
  return Boolean(rows[0]?.own);
}
