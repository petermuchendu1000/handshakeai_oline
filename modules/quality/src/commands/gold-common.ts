/** Who may author gold sets (16 §6.1): QA lead with `gold_sets:write`, a Standards Author in the field, a lab for client sets. */
import type { CommandContext, DbTransaction } from '@pantheons/kernel';
import { isPractitioner, isQaLead, labCan, staffCan } from '../infra/access';
import { qualificationsOf } from '../infra/referees';

export async function canAuthorGold(ctx: CommandContext, w: DbTransaction, set: { labOrgId: string | null; fieldId: string; source: string }, permission: 'gold_sets:write' | 'gold_sets:approve' = 'gold_sets:write'): Promise<'staff' | 'standards_author' | 'lab' | null> {
  if (isQaLead(ctx.actor) && (await staffCan(ctx.tx, permission, set.labOrgId, set.fieldId))) return 'staff';
  if (isPractitioner(ctx.actor)) {
    const quals = await qualificationsOf(w, ctx.actor.practitionerId as string);
    if (quals.some((q) => q.fieldId === set.fieldId && q.status === 'active' && (q.levelSource === 'standards_author' || q.levelSource === 'panel_lead'))) return 'standards_author';
  }
  if (ctx.actor.kind === 'lab_member' && set.labOrgId && set.source !== 'adjudicated' && permission === 'gold_sets:write' && (await labCan(ctx.tx, set.labOrgId, 'pilots:decide'))) return 'lab';
  return null;
}
