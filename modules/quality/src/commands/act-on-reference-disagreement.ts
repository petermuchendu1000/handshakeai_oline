/**
 * quality.ActOnReferenceDisagreement (16 §5.1, §4.7 step 5; L-10; lab researcher with `pilots:decide`): row actions on
 * items where practitioners disagree with the lab's reference — `reference_wrong` disputes the gold item (re-adjudication),
 * `clarify_standard` is shown to Standards staff (no 13 subscriber, R-032), `practitioners_wrong` marks a calibration
 * example candidate.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityGoldItemDisputed, QualityReferenceDisagreementActed } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isLabMember, labCan } from '../infra/access';
import { disputeGoldItem, goldItemById } from '../infra/gold';
import { insertDisagreementAction } from '../infra/pilots';
import { guarded, storeText } from '../infra/sql';
import { qfail, tid } from './common';

export const ActOnReferenceDisagreement = defineCommand({
  name: 'quality.ActOnReferenceDisagreement',
  input: z.object({ pilotRoundId: z.uuid().nullable().default(null), goldItemId: z.uuid(), action: z.enum(['reference_wrong', 'clarify_standard', 'practitioners_wrong']), note: z.string().trim().max(5000).nullable().default(null), clauseId: z.uuid().optional() }),
  output: z.object({ actionId: z.uuid().nullable(), existing: z.boolean() }),
  consequential: false,
  authorize: isLabMember,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const item = await goldItemById(w, input.goldItemId);
      if (!item || !item.labOrgId || item.labOrgId !== ctx.actor.labOrgId) return qfail('notFound');
      if (!(await labCan(ctx.tx, item.labOrgId, 'pilots:decide'))) return qfail('notFound');
      return guarded(w, async (sql) => {
        const note = input.note ? await storeText(sql, input.note, item.labOrgId) : null;
        const id = await insertDisagreementAction(sql, { labOrgId: item.labOrgId as string, pilotRoundId: input.pilotRoundId, goldItemId: item.id, action: input.action, noteSha256: note, actedByUserId: ctx.actor.userId as string });
        if (!id) return ok({ actionId: null as string | null, existing: true });
        if (input.action === 'reference_wrong' && (await disputeGoldItem(sql, item.id, ctx.now))) {
          const d = await ctx.emit(QualityGoldItemDisputed, { gold_item_id: tid('gld', item.id), source: 'lab_reference_wrong' }, { aggregateId: item.id, tenantId: item.labOrgId });
          if (!d.ok) return d;
        }
        const e = await ctx.emit(QualityReferenceDisagreementActed, { gold_item_id: tid('gld', item.id), action: input.action, ...(input.clauseId ? { clause_id: tid('cls', input.clauseId) } : {}) }, { aggregateId: item.id, tenantId: item.labOrgId });
        if (!e.ok) return e;
        return ok({ actionId: id, existing: false });
      });
    }),
});
