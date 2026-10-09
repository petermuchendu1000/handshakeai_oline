/** quality.CreateGoldSet (16 §5.1, §3.6; A-13): a gold set bound to a field and brief type, with its first draft version on a Standard version (C3). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner, isQaLead } from '../infra/access';
import { insertGoldSet, insertVersion } from '../infra/gold';
import { guarded } from '../infra/sql';
import { callUpstream, LabsGetStandardVersion } from '../infra/upstream';
import { qfail } from './common';
import { canAuthorGold } from './gold-common';

export const CreateGoldSet = defineCommand({
  name: 'quality.CreateGoldSet',
  input: z.object({
    labOrgId: z.uuid().nullable().default(null),
    projectId: z.uuid().nullable().default(null),
    fieldId: z.uuid(),
    briefType: z.enum(['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code']),
    name: z.string().trim().min(1).max(200),
    source: z.enum(['client', 'adjudicated', 'mixed']),
    purpose: z.enum(['production_reference', 'calibration', 'qualification', 'referee_calibration']),
    standardVersionId: z.uuid(),
  }),
  output: z.object({ goldSetId: z.uuid(), goldSetVersionId: z.uuid() }),
  consequential: false,
  authorize: (a) => isQaLead(a) || isPractitioner(a) || a.kind === 'lab_member',
  handler: async (ctx, input) => {
    const sv = await callUpstream(ctx.query, ctx.tx, LabsGetStandardVersion, { standardVersionId: input.standardVersionId });
    if (!sv.ok) return sv;
    return ctx.asWriter('quality', async (w) => {
      if (!(await canAuthorGold(ctx, w, input))) return qfail('notFound');
      return guarded(w, async (sql) => {
        const goldSetId = await insertGoldSet(sql, { labOrgId: input.labOrgId, projectId: input.projectId, fieldId: input.fieldId, briefType: input.briefType, name: input.name, source: input.source, purpose: input.purpose });
        const v = await insertVersion(sql, { labOrgId: input.labOrgId, goldSetId, standardVersionId: input.standardVersionId, supersedesVersionId: null });
        return ok({ goldSetId, goldSetVersionId: v.id });
      });
    });
  },
});
