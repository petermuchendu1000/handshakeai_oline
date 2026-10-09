/** Staff permission checks as the request's actor (`app.staff_can`, 00 §5.3): client and field scope from the grants. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null, fieldId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}::uuid, ${fieldId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

export async function isAdvocateFor(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.is_advocate_for(${practitionerId}::uuid) as ok`;
  return rows[0]?.ok === true;
}
