/**
 * Lookups event handlers need before they choose a command (15 §5.4 "VoidBrief (qualification briefs)").
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

/**
 * Open qualification briefs of an attempt or a practitioner (`vetting.qualification_attempt.expired`, `.withdrawn`,
 * `vetting.application.withdrawn`). Work holds no attempt → qualification mapping, so `vetting.qualification.retired`
 * resolves to no briefs here; 12 expires or withdraws the affected attempts, which arrive as their own events.
 */
export async function briefIdsOfQualificationTarget(tx: DbTransaction, t: { attemptId?: string | null; practitionerId?: string | null; qualificationId?: string | null }): Promise<string[]> {
  if (!t.attemptId && !t.practitionerId) return [];
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select id from work.briefs
     where purpose = 'qualification' and status in ('reserved','in_progress','set_aside','submitted','in_review')
       and (${t.attemptId ?? null}::uuid is null or qualification_attempt_id = ${t.attemptId ?? null})
       and (${t.practitionerId ?? null}::uuid is null or practitioner_id = ${t.practitionerId ?? null})`;
  return rows.map((r) => r.id);
}
