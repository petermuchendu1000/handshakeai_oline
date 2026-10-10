/**
 * quality.FlagGoldDispute (16 §5.1, §3.7, §4.5 step 3; A-13; system rule GD-1, an upheld calibration-reference
 * challenge, an L-10 `reference_wrong`, or a QA lead): the item leaves scoring at once; rounds that scored it get a
 * pending-dispute count (E-22 "pending reference review"); `quality.gold_item.disputed`.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { QualityGoldItemDisputed } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isQaLead } from '../infra/access';
import { disputeGoldItem, goldItemById, goldSetById, versionById } from '../infra/gold';
import { guarded } from '../infra/sql';
import { qfail, tid } from './common';
import { canAuthorGold } from './gold-common';

export const FlagGoldDispute = defineCommand({
  name: 'quality.FlagGoldDispute',
  input: z.object({ goldItemId: z.uuid(), source: z.enum(['rule_gd1', 'challenge_upheld', 'lab_reference_wrong', 'qa_lead', 'lab_reference_disagreement']) }),
  output: z.object({ goldItemId: z.uuid(), disputed: z.boolean() }),
  consequential: false,
  authorize: (a) => isSystem(a) || isQaLead(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const item = await goldItemById(w, input.goldItemId);
      if (!item) return qfail('notFound');
      if (!isSystem(ctx.actor)) {
        const version = await versionById(w, item.goldSetVersionId, true);
        const set = version ? await goldSetById(w, version.goldSetId) : null;
        if (!set || !(await canAuthorGold(ctx, w, set))) return qfail('notFound');
      }
      if (item.status !== 'active') return ok({ goldItemId: item.id, disputed: item.status === 'disputed' });
      return guarded(w, async (sql) => {
        await disputeGoldItem(sql, item.id, ctx.now);
        await sql`update quality.calibration_rounds c set pending_dispute_count = pending_dispute_count + 1
                   where exists (select 1 from quality.calibration_results r where r.calibration_round_id = c.id and r.gold_item_id = ${item.id})`;
        const e = await ctx.emit(QualityGoldItemDisputed, { gold_item_id: tid('gld', item.id), source: input.source }, { aggregateId: item.id, tenantId: item.labOrgId });
        if (!e.ok) return e;
        return ok({ goldItemId: item.id, disputed: true });
      });
    }),
});
