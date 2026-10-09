/** staffing.CreatePanel (14 §5.1, A-05): a field panel starts `waitlist_only` with no forecast (§3.1). */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { callExternal, ProfileGetTaxonomy } from '../infra/external';
import { findPanelByField, insertPanel } from '../infra/panels-repo';
import { staffCan } from '../infra/scope';

export const CreatePanel = defineCommand({
  name: 'staffing.CreatePanel',
  input: z.object({
    fieldId: z.uuid(),
    parentPanelId: z.uuid().nullable().default(null),
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120),
    displayNameKey: z.string().min(1).max(200),
    isListed: z.boolean().default(false),
  }),
  output: z.object({ panelId: z.uuid() }),
  consequential: false,
  errors: [STAFFING_ERRORS.panelExists.code, STAFFING_ERRORS.forbidden.code, STAFFING_ERRORS.dependency.code],
  authorize: staff('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'panels:configure'))) return fail(STAFFING_ERRORS.forbidden);
    const taxonomy = await callExternal(ctx, ProfileGetTaxonomy, {});
    if (!taxonomy.ok) return taxonomy;
    const field = taxonomy.value.fields.find((f) => f.id === input.fieldId);
    if (!field || field.status !== 'active' || taxonomy.value.publishedAt === null) return fail({ ...STAFFING_ERRORS.validation, details: { field: 'fieldId', reason: 'not_published' } });
    if (await findPanelByField(ctx.tx, input.fieldId)) return fail(STAFFING_ERRORS.panelExists);
    return ctx.asWriter('staffing', async (w) => {
      const panelId = await insertPanel(w, input);
      if (panelId === null) return fail(STAFFING_ERRORS.panelExists);
      await ctx.recordAudit({ action: 'create', objectType: 'panel', objectId: panelId, details: { slug: input.slug } });
      return ok({ panelId });
    });
  },
});
