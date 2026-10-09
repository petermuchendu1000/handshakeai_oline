/**
 * Recipe-read auditing (13 §4.6 step 2, L21, C16): every lab or staff read of Standard content writes
 * `platform.record_audit` in the query's own transaction. As the request role the kernel function derives the actor
 * from the session (it ignores the actor columns we pass), and sets tenant visibility (D-19) from `labOrgId`.
 */
import type { ActorContext, DbTransaction } from '@pantheons/kernel';
import { sqlOf } from './sql';

export async function auditStandardRead(
  tx: DbTransaction,
  actor: ActorContext,
  r: { readonly objectType: 'standard_version' | 'standard_diff' | 'pinned_standard'; readonly standardVersionId: string; readonly labOrgId: string; readonly projectId: string; readonly query: string },
): Promise<void> {
  if (actor.kind !== 'lab_member' && actor.kind !== 'staff') return;
  const sql = sqlOf(tx);
  await sql`select platform.record_audit(
    p_action => 'view', p_object_type => ${r.objectType}, p_correlation_id => ${actor.correlationId},
    p_actor_kind => ${actor.kind}, p_object_id => ${r.standardVersionId}, p_actor_user_id => ${actor.userId},
    p_lab_org_id => ${r.labOrgId}, p_project_id => ${r.projectId},
    p_details => ${sql.json({ query: r.query } as never)})`;
}
