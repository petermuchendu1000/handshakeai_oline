/** staffing.DiscardPanelSpecDraft (14 §3.5 `draft --> [*]`; L-07): a draft only; confirmed versions stay. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isLabMember, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { labCan, staffCan } from '../infra/scope';
import { discardDraft, findSpec } from '../infra/specs-repo';

export const DiscardPanelSpecDraft = defineCommand({
  name: 'staffing.DiscardPanelSpecDraft',
  input: z.object({ panelSpecId: z.uuid() }),
  output: z.object({ discarded: z.boolean() }),
  consequential: false,
  authorize: either(isLabMember, staff('delivery_lead')),
  handler: async (ctx, input) => {
    const spec = await findSpec(ctx.tx, input.panelSpecId);
    if (!spec) return fail(STAFFING_ERRORS.notFound);
    const allowed = ctx.actor.kind === 'lab_member' ? await labCan(ctx.tx, spec.labOrgId, 'panel_specs:read') : await staffCan(ctx.tx, 'matching:read', spec.labOrgId);
    if (!allowed) return fail(STAFFING_ERRORS.forbidden);
    if (spec.status !== 'draft') return fail(STAFFING_ERRORS.specImmutable);
    return ctx.asWriter('staffing', async (w) => {
      const discarded = await discardDraft(w, spec.id);
      await ctx.recordAudit({ action: 'delete', objectType: 'panel_spec', objectId: spec.id, labOrgId: spec.labOrgId });
      return ok({ discarded });
    });
  },
});
