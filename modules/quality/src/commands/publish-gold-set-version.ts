/**
 * quality.PublishGoldSetVersion (16 §5.1, §3.6; A-13, A-09): every non-retired item active, adjudicated by ≥ 2
 * independent experts (database guard), the publisher not the only adjudicator of any item. `content_sha256` over the
 * canonical (item_id, reference_values); DR `GOLD/publish`; `quality.gold_set.published`; previous version superseded.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityGoldSetPublished } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { goldVersionContentSha256 } from '../domain/gold';
import { isPractitioner, isQaLead } from '../infra/access';
import { adjudicationsOf, goldSetById, itemsOfVersion, publishVersion, versionById } from '../infra/gold';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';
import { canAuthorGold } from './gold-common';

export const PublishGoldSetVersion = defineCommand({
  name: 'quality.PublishGoldSetVersion',
  input: z.object({ goldSetVersionId: z.uuid(), reasoning: z.string().trim().min(40).max(5000) }),
  output: z.object({ goldSetVersionId: z.uuid(), contentSha256: z.string(), itemCount: z.number().int(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'GOLD',
  commitments: ['C16', 'C3'],
  errors: ['QUALITY.ADJUDICATORS_INSUFFICIENT'],
  authorize: (a) => isQaLead(a) || isPractitioner(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const version = await versionById(w, input.goldSetVersionId, true);
      if (!version || version.status !== 'draft') return qfail('invalidTransition');
      const set = await goldSetById(w, version.goldSetId);
      if (!set || !(await canAuthorGold(ctx, w, set, 'gold_sets:approve'))) return qfail('notFound');
      const items = (await itemsOfVersion(w, version.id)).filter((i) => i.status !== 'retired');
      if (items.length === 0 || items.some((i) => i.status !== 'active' || !i.referenceValues)) return qfail('adjudicatorsInsufficient', { reason: 'items_not_active' });
      const adjudications = await adjudicationsOf(w, items.map((i) => i.id));
      for (const i of items) {
        const mine = adjudications.filter((a) => a.goldItemId === i.id && a.role !== 'lab_reference');
        if (mine.length === 1 && mine[0]?.adjudicatorUserId === ctx.actor.userId) return qfail('adjudicatorsInsufficient', { reason: 'publisher_only_adjudicator' });
      }
      const sha = goldVersionContentSha256(items.map((i) => ({ itemId: i.itemId, referenceValues: i.referenceValues as Record<string, string | number> })));
      // `FAMILY/code`: a bare code splits to an empty code and fails `STANDING.REASON_CODE_NOT_CURRENT`, so no
      // gold set version could be published at all. The code itself was already in the taxonomy as GOLD/publish.
      const dr = await ctx.recordDecision({ action: 'GOLD/publish', reasonCode: reasonIn('GOLD/publish', 'publish'), reasoning: input.reasoning, subject: { type: 'gold_set_version', id: tid('gsv', version.id) }, ...(set.labOrgId ? { labOrgId: set.labOrgId } : {}), actorFieldId: set.fieldId, commitments: ['C16', 'C3'], facts: { content_sha256: sha, item_count: items.length } });
      if (!dr.ok) return dr;
      const drId = plain(dr.value.decisionRecordId);
      return guarded(w, async (sql) => {
        await publishVersion(sql, version.id, { contentSha256: sha, itemCount: items.length, publishedAt: ctx.now, decisionRecordId: drId });
        const e = await ctx.emit(QualityGoldSetPublished, { gold_set_version_id: tid('gsv', version.id), standard_version_id: tid('std', version.standardVersionId), item_count: items.length }, { aggregateId: version.id, tenantId: set.labOrgId });
        if (!e.ok) return e;
        return ok({ goldSetVersionId: version.id, contentSha256: sha, itemCount: items.length, decisionRecordId: drId });
      });
    }),
});
