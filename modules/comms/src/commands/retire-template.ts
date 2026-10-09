/**
 * comms.RetireTemplate (22 §3.1 published → retired): only when the type is retired or a replacement is published,
 * and no queued message still waits on it (queued messages keep their rendered body, 22 §10.2).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { typeById } from '../infra/catalogue-repo';
import { queuedMessagesOfTemplate, retireTemplate, templateById } from '../infra/templates-repo';
import { hasAnyStaffRole, TEMPLATE_APPROVERS } from './authorize';

export const RetireTemplate = defineCommand({
  name: 'comms.RetireTemplate',
  input: z.object({ templateId: z.uuid(), replacementTemplateId: z.uuid().nullable().default(null) }),
  output: z.object({ templateId: z.uuid() }),
  consequential: false,
  errors: [COMMS_ERRORS.templateInUse.code, COMMS_ERRORS.approverIneligible.code],
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_APPROVERS),
  handler: async (ctx, input) => {
    const t = await templateById(ctx.tx, input.templateId);
    if (t === null) return fail(COMMS_ERRORS.notFound);
    if (t.isRightsTemplate && !(ctx.actor.staffRoles ?? []).includes('legal_approver')) return fail(COMMS_ERRORS.approverIneligible);
    const type = await typeById(ctx.tx, t.notificationTypeId);
    const replacement = input.replacementTemplateId ? await templateById(ctx.tx, input.replacementTemplateId) : null;
    if (type?.status === 'active' && (replacement === null || replacement.currentVersionId === null)) return fail({ ...COMMS_ERRORS.templateInUse, details: { reason: 'type_active' } });
    if ((await queuedMessagesOfTemplate(ctx.tx, t.id)) > 0) return fail({ ...COMMS_ERRORS.templateInUse, details: { reason: 'queued_messages' } });
    return ctx.asWriter('comms', async (w) => {
      if (!(await retireTemplate(w, t.id))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'edit', objectType: 'template', objectId: t.id, details: { retired: true } });
      return ok({ templateId: t.id });
    });
  },
});
