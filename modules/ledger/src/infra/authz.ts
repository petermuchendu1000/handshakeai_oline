/** Row-scope permission checks through the kernel RLS helpers, run in the actor's base role (00 §5). */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './sql';

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null): Promise<boolean> {
  const rows = await sql(tx)<{ ok: boolean }[]>`select coalesce(app.staff_can(${permission}, ${labOrgId}::uuid), false) as ok`;
  return rows[0]?.ok ?? false;
}

export async function labCan(tx: DbTransaction, labOrgId: string, permission: string): Promise<boolean> {
  const rows = await sql(tx)<{ ok: boolean }[]>`select coalesce(app.has_lab_permission(${labOrgId}::uuid, ${permission}), false) as ok`;
  return rows[0]?.ok ?? false;
}
