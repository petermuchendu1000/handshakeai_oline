/** Small cross-module reads for advocate exclusion checks (24 §4.8). Fail-closed callers handle the empty case. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

/** Open account reviews or appeals of a practitioner, read from 18's tables (RLS applies). */
export async function openCasesOf(tx: DbTransaction, caseType: 'account_review' | 'appeal', practitionerId: string): Promise<string[]> {
  try {
    if (caseType === 'account_review') {
      const rows = await sqlOf(tx)<{ id: string }[]>`select id from standing.account_reviews where subject_practitioner_id = ${practitionerId} and status not in ('closed', 'withdrawn') limit 50`;
      return rows.map((r) => r.id);
    }
    const rows = await sqlOf(tx)<{ id: string }[]>`select id from standing.appeals where subject_practitioner_id = ${practitionerId} and status not in ('decided', 'withdrawn') limit 50`;
    return rows.map((r) => r.id);
  } catch {
    return [];
  }
}

/** The user id behind a staff member, for comparing against 18's exclusion list. */
export async function advocateUserId(tx: DbTransaction, staffMemberId: string): Promise<string | null> {
  try {
    const rows = await sqlOf(tx)<{ userId: string | null }[]>`select user_id as "userId" from iam.staff_members where id = ${staffMemberId}`;
    return rows[0]?.userId ?? null;
  } catch {
    return null;
  }
}
