/** Row-level scope checks through the database helpers (00 §5.3), read as the actor. */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './db';

/** `app.staff_can(permission, lab_org_id)`: an active aal2 grant covering the permission and the client. */
export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null): Promise<boolean> {
  const rows = await sql(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

/** `app.has_lab_permission(lab_org_id, permission)`: a lab membership holding the permission. */
export async function labCan(tx: DbTransaction, labOrgId: string, permission: string): Promise<boolean> {
  const rows = await sql(tx)<{ ok: boolean }[]>`select app.has_lab_permission(${labOrgId}::uuid, ${permission}) as ok`;
  return rows[0]?.ok === true;
}
