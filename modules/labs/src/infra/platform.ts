/** Platform kernel calls module 13 makes outside the clock helpers: legal hold and deletion receipts (26 §4.8). */
import type { DbTransaction } from '@pantheons/kernel';
import { sqlOf } from './sql';

export async function isUnderLegalHold(tx: DbTransaction, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${practitionerId}) as held`;
  return rows[0]?.held === true;
}

/** Receipt for 13's part of an account deletion (as writer_labs; grant in 13's migration). */
export async function recordDeletionReceipt(w: DbTransaction, r: { practitionerId: string; ids: readonly string[]; status: 'executed' | 'held'; rowCount: number }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`select platform.record_deletion_receipt(
      p_kind => 'account_deletion', p_owner_module => 'labs', p_scope_digest_sha256 => platform.scope_digest(${r.ids as string[]}::uuid[]),
      p_status => ${r.status}, p_subject_practitioner_id => ${r.practitionerId}, p_row_count => ${r.rowCount},
      p_is_practitioner_visible => true) as id`;
  return rows[0]!.id;
}
