/** staffing.SavePanelSpecDraft (14 §5.1; L-07): edits a draft only; a confirmed version is immutable (trigger). */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isLabMember, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { labCan, staffCan } from '../infra/scope';
import { findSpec, updateDraft, writeChildren } from '../infra/specs-repo';
import { compositionWithin100, specBodySchema } from './_spec-input';

export const SavePanelSpecDraft = defineCommand({
  name: 'staffing.SavePanelSpecDraft',
  input: specBodySchema.extend({ panelSpecId: z.uuid() }),
  output: z.object({ panelSpecId: z.uuid() }),
  consequential: false,
  errors: [STAFFING_ERRORS.specImmutable.code, STAFFING_ERRORS.validation.code],
  authorize: either(isLabMember, staff('delivery_lead')),
  handler: async (ctx, input) => {
    const spec = await findSpec(ctx.tx, input.panelSpecId);
    if (!spec) return fail(STAFFING_ERRORS.notFound);
    const allowed = ctx.actor.kind === 'lab_member' ? await labCan(ctx.tx, spec.labOrgId, 'panel_specs:read') : await staffCan(ctx.tx, 'matching:read', spec.labOrgId);
    if (!allowed) return fail(STAFFING_ERRORS.forbidden);
    if (spec.status !== 'draft') return fail(STAFFING_ERRORS.specImmutable);
    if (!compositionWithin100(input.compositionTargets)) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'composition_over_100' } });
    return ctx.asWriter('staffing', async (w) => {
      if (!(await updateDraft(w, spec.id, input.placesNeeded, input.targetReadyOn))) return fail(STAFFING_ERRORS.specImmutable);
      await writeChildren(w, spec, input.rows, input.compositionTargets.map((t) => ({ dimension: 'practice_setting' as const, ...t })));
      await ctx.recordAudit({ action: 'edit', objectType: 'panel_spec', objectId: spec.id, labOrgId: spec.labOrgId });
      return ok({ panelSpecId: spec.id });
    });
  },
});
