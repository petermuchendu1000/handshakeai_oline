/**
 * quality.RegisterCeilingReference (16 §5.1, §4.9.3; A-11; data owner): a published external human–human agreement
 * figure, shown only as a labelled reference with its citation, never used for ceiling or target status.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isDataOwner, staffCan } from '../infra/access';
import { insertCeilingReference } from '../infra/measurement';
import { guarded } from '../infra/sql';
import { qfail } from './common';

export const RegisterCeilingReference = defineCommand({
  name: 'quality.RegisterCeilingReference',
  input: z.object({ label: z.string().trim().min(1).max(200), citation: z.string().trim().min(10).max(2000), sourceUrl: z.string().url().startsWith('https://').nullable().default(null), statistic: z.enum(['percent_agreement', 'krippendorff_alpha', 'cohen_kappa', 'fleiss_kappa', 'other']), valueBps: z.number().int().min(-10000).max(10000), nItems: z.number().int().min(1).nullable().default(null), taskFamily: z.string().trim().min(1).max(200) }),
  output: z.object({ ceilingReferenceId: z.uuid() }),
  consequential: false,
  authorize: isDataOwner,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'quality_methods:approve'))) return qfail('notFound');
    return ctx.asWriter('quality', (w) =>
      guarded(w, async (sql) => {
        const id = await insertCeilingReference(sql, input);
        await ctx.recordAudit({ action: 'create', objectType: 'ceiling_reference', objectId: id });
        return ok({ ceilingReferenceId: id });
      }),
    );
  },
});
