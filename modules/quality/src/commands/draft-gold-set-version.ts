/** quality.DraftGoldSetVersion (16 §5.1, §3.6; A-13): a new draft version (e.g. for a new Standard version, or to correct a reference). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner, isQaLead } from '../infra/access';
import { goldSetById, insertVersion, versionsOf } from '../infra/gold';
import { guarded } from '../infra/sql';
import { callUpstream, LabsGetStandardVersion } from '../infra/upstream';
import { qfail } from './common';
import { canAuthorGold } from './gold-common';

export const DraftGoldSetVersion = defineCommand({
  name: 'quality.DraftGoldSetVersion',
  input: z.object({ goldSetId: z.uuid(), standardVersionId: z.uuid() }),
  output: z.object({ goldSetVersionId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  authorize: (a) => isQaLead(a) || isPractitioner(a),
  handler: async (ctx, input) => {
    const sv = await callUpstream(ctx.query, ctx.tx, LabsGetStandardVersion, { standardVersionId: input.standardVersionId });
    if (!sv.ok) return sv;
    return ctx.asWriter('quality', async (w) => {
      const set = await goldSetById(w, input.goldSetId);
      if (!set || !(await canAuthorGold(ctx, w, set))) return qfail('notFound');
      const versions = await versionsOf(w, [set.id]);
      if (versions.some((v) => v.status === 'draft')) return qfail('invalidTransition', { reason: 'draft_exists' });
      const latest = versions.find((v) => v.status === 'published') ?? null;
      return guarded(w, async (sql) => {
        const v = await insertVersion(sql, { labOrgId: set.labOrgId, goldSetId: set.id, standardVersionId: input.standardVersionId, supersedesVersionId: latest?.id ?? null });
        return ok({ goldSetVersionId: v.id, versionNo: v.versionNo });
      });
    });
  },
});
