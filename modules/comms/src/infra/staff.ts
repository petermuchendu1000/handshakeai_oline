/** The acting staff member (00 §5.1 `app.staff_member_id()`), read in the actor's transaction. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export async function currentStaffMemberId(tx: DbTransaction): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string | null }[]>`select app.staff_member_id() as id`;
  return rows[0]?.id ?? null;
}
