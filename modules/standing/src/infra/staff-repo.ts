/** Staff permission checks as the request's actor (`app.staff_can`, 00 §5.3): client and field scope from the grants. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null, fieldId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}::uuid, ${fieldId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

/**
 * Whether the signed-in staff member holds one of the case type's **registered** read permissions
 * (`standing.conflict_case_types.read_permissions`, 18 §4.4). One hard-coded `appeals:read` used to stand for
 * every case type, which hid an application's exclusion set from the only staff who decide applications.
 */
export async function staffCanReadCaseExclusions(tx: DbTransaction, caseType: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select standing.staff_can_read_case_exclusions(${caseType}) as ok`;
  return rows[0]?.ok === true;
}

export async function isAdvocateFor(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.is_advocate_for(${practitionerId}::uuid) as ok`;
  return rows[0]?.ok === true;
}
