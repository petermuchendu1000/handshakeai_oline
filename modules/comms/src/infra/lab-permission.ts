/** Lab permission checks through 10's RLS helper (00 §5.4), in the actor's transaction. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export async function hasLabPermission(tx: DbTransaction, labOrgId: string, permission: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.has_lab_permission(${labOrgId}::uuid, ${permission}) as ok`;
  return rows[0]?.ok === true;
}

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}::uuid) as ok`;
  return rows[0]?.ok === true;
}
