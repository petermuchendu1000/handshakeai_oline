/** Permission checks through 10's RLS helpers in the actor's transaction (00 §5.3, §5.4; 24 §6.1). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

export async function labCan(tx: DbTransaction, labOrgId: string, permission: string, projectId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.has_lab_permission(${labOrgId}::uuid, ${permission}, ${projectId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

export async function isAdvocateFor(tx: DbTransaction, practitionerId: string | null): Promise<boolean> {
  if (practitionerId === null) return false;
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.is_advocate_for(${practitionerId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

export async function canReadTicket(tx: DbTransaction, ticketId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select support.can_read_ticket(${ticketId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

export async function currentStaffMemberId(tx: DbTransaction): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string | null }[]>`select app.staff_member_id() as id`;
  return rows[0]?.id ?? null;
}

/** Staff write scope on a ticket (24 §6.1 "scoped"): `support:write` covering the tenant, or the assigned Advocate. */
export async function staffMayWrite(tx: DbTransaction, t: { labOrgId: string | null; requesterPractitionerId: string | null; routeKey: string }): Promise<'support' | 'advocate' | 'privacy' | null> {
  if (await staffCan(tx, 'support:write', t.labOrgId)) return 'support';
  if (t.routeKey === 'privacy' && (await staffCan(tx, 'privacy_requests:write'))) return 'privacy';
  if (['good_standing', 'something_else', 'pay'].includes(t.routeKey) && (await staffCan(tx, 'advocacy:read')) && (await isAdvocateFor(tx, t.requesterPractitionerId))) return 'advocate';
  return null;
}
