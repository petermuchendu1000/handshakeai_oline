/**
 * quality.AddGoldCandidate (16 §5.1, §3.7, §4.5 step 7; A-13, L-10): candidate items in a draft version. While
 * D-09 = `never`, items that originate from a qualification submission are refused (Q-INV-10). A lab's own reference
 * value (client sets) is stored as a `lab_reference` adjudication.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner, isQaLead } from '../infra/access';
import { goldSetById, insertAdjudication, insertGoldItem, versionById } from '../infra/gold';
import { guarded, q, storeText } from '../infra/sql';
import { qfail } from './common';
import { canAuthorGold } from './gold-common';

export const AddGoldCandidate = defineCommand({
  name: 'quality.AddGoldCandidate',
  input: z.object({
    goldSetVersionId: z.uuid(),
    itemIds: z.array(z.uuid()).min(1).max(500),
    labReference: z.object({ values: z.record(z.string(), z.union([z.string(), z.number()])), rationale: z.string().trim().min(1).max(5000) }).optional(),
  }),
  output: z.object({ added: z.number().int(), goldItemIds: z.array(z.uuid()) }),
  consequential: false,
  errors: ['QUALITY.QUALIFICATION_ANSWERS_NOT_GOLD'],
  authorize: (a) => isQaLead(a) || isPractitioner(a) || a.kind === 'lab_member',
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const version = await versionById(w, input.goldSetVersionId, true);
      if (!version || version.status !== 'draft') return qfail('invalidTransition', { reason: 'version_not_draft' });
      const set = await goldSetById(w, version.goldSetId);
      if (!set) return qfail('notFound');
      const who = await canAuthorGold(ctx, w, set);
      if (!who) return qfail('notFound');
      if (input.labReference && (who !== 'lab' || set.source === 'adjudicated')) return qfail('notFound');
      // D-09 = never (the documented default): no qualification answers become references.
      const qualification = await q(w)<{ item_id: string }[]>`select distinct item_id from quality.submission_assessments where item_id = any(${input.itemIds}) and purpose = 'qualification'`;
      if (qualification.length > 0) return qfail('qualificationAnswersNotGold', { items: qualification.length });
      return guarded(w, async (sql) => {
        const ids: string[] = [];
        for (const itemId of input.itemIds) {
          const id = await insertGoldItem(sql, set.labOrgId, version.id, itemId);
          if (!id) continue;
          ids.push(id);
          if (input.labReference) {
            const hash = await storeText(sql, input.labReference.rationale, set.labOrgId);
            await insertAdjudication(sql, { labOrgId: set.labOrgId, goldItemId: id, practitionerId: null, userId: ctx.actor.userId as string, role: 'lab_reference', round: 'initial', values: input.labReference.values, rationaleSha256: hash, workSessionId: null });
          }
        }
        return ok({ added: ids.length, goldItemIds: ids });
      });
    }),
});
