/**
 * Row-scope permission checks through the kernel RLS helpers (`app.staff_can`, `app.has_lab_permission`), run in the
 * actor's base role so the database decides from the session's grants and memberships (00 §5).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './sql';

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null, fieldId: string | null = null): Promise<boolean> {
  const rows = await sql(tx)<{ ok: boolean }[]>`select coalesce(app.staff_can(${permission}, ${labOrgId}::uuid, ${fieldId}::uuid), false) as ok`;
  return rows[0]?.ok ?? false;
}

export async function labCan(tx: DbTransaction, labOrgId: string, permission: string): Promise<boolean> {
  const rows = await sql(tx)<{ ok: boolean }[]>`select coalesce(app.has_lab_permission(${labOrgId}::uuid, ${permission}), false) as ok`;
  return rows[0]?.ok ?? false;
}
