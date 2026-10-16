/**
 * quality.RetireGoldItem (16 §5.1, §3.7, §4.5 steps 4–6; A-13): DR `GOLD/retire`; `quality.gold_item.retired`. The
 * recalculation (own subscriber) removes the item from every score it entered, never lowering a pass (Q-INV-9).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityGoldItemRetired } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isQaLead } from '../infra/access';
import { goldItemById, goldSetById, retireGoldItem, versionById } from '../infra/gold';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';
import { canAuthorGold } from './gold-common';

export const RetireGoldItem = defineCommand({
  name: 'quality.RetireGoldItem',
  input: z.object({ goldItemId: z.uuid(), reason: z.enum(['incorrect_reference', 'leaked', 'standard_changed', 'ambiguous', 'over_exposed']), reasoning: z.string().trim().min(40).max(5000) }),
  output: z.object({ goldItemId: z.uuid(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'GOLD',
  commitments: ['C16'],
  authorize: isQaLead,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const item = await goldItemById(w, input.goldItemId);
      if (!item || item.status === 'retired') return qfail('invalidTransition');
      const version = await versionById(w, item.goldSetVersionId, true);
      const set = version ? await goldSetById(w, version.goldSetId) : null;
      if (!set || !(await canAuthorGold(ctx, w, set, 'gold_sets:approve'))) return qfail('notFound');
      const dr = await ctx.recordDecision({ action: 'GOLD/retire', reasonCode: reasonIn('GOLD/retire', input.reason), reasoning: input.reasoning, subject: { type: 'gold_item', id: tid('gld', item.id) }, ...(set.labOrgId ? { labOrgId: set.labOrgId } : {}), actorFieldId: set.fieldId, commitments: ['C16'] });
      if (!dr.ok) return dr;
      const drId = plain(dr.value.decisionRecordId);
      return guarded(w, async (sql) => {
        if (!(await retireGoldItem(sql, item.id, input.reason, ctx.now, drId))) return qfail('invalidTransition');
        const e = await ctx.emit(QualityGoldItemRetired, { gold_item_id: tid('gld', item.id), reason: input.reason, decision_record_id: tid('dcr', drId) }, { aggregateId: item.id, tenantId: set.labOrgId });
        if (!e.ok) return e;
        return ok({ goldItemId: item.id, decisionRecordId: drId });
      });
    }),
});
