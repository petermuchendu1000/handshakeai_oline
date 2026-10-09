/** `labs.EditSowDraft` (13 §5.1.3): replace a draft's body and terms (optimistic on `updated_at`); the estimate is recomputed. */
import { defineCommand, instantSchema, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { sowBodySchema } from '../domain/sow';
import { getSow, getSowVersion, updateSowDraft } from '../infra/sow-repo';
import { isStaffWith, staffCan } from './_shared';
import { sowTermsInput, toRepoTerms, windDownProjectionInput } from './_sow-terms';
import { projectedWindDown } from './_wind-down';

export const EditSowDraft = defineCommand({
  name: 'labs.EditSowDraft',
  input: z.object({ sowVersionId: z.uuid(), expectedUpdatedAt: instantSchema.nullable().default(null), body: sowBodySchema, terms: sowTermsInput, windDown: windDownProjectionInput }),
  output: z.object({ sowVersionId: z.uuid(), windDownEstimateMinor: z.string().nullable() }),
  consequential: false,
  errors: labsCodes('SOW_IMMUTABLE', 'CONFLICT'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'sow:write', version.labOrgId))) return labsFail('FORBIDDEN');
    if (version.status !== 'draft') return labsFail('SOW_IMMUTABLE', { status: version.status });
    const estimate = await projectedWindDown(ctx, { ...input.windDown, currency: input.terms.currency, labEndingNoticeDays: input.terms.labEndingNoticeDays, practitionerNoticeDays: input.terms.practitionerNoticeDays });
    return ctx.asWriter('labs', async (w) => {
      if (!(await updateSowDraft(w, version.id, input.expectedUpdatedAt, input.body, toRepoTerms(input.terms, estimate), estimate === null ? null : ctx.now))) return labsFail('CONFLICT');
      const sow = await getSow(w, version.sowId);
      await ctx.recordAudit({ action: 'edit', objectType: 'sow_version', objectId: version.id, labOrgId: version.labOrgId, projectId: sow?.projectId ?? null, details: { version_no: version.versionNo } });
      return ok({ sowVersionId: version.id, windDownEstimateMinor: estimate === null ? null : estimate.toString() });
    });
  },
});
