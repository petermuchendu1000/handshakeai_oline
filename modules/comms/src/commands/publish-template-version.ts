/**
 * comms.PublishTemplateVersion (22 §3.1 in_review → published; COM-12): the publisher is not the author, a rights
 * template (C2–C5) is published by a legal_approver, warnings need a note, every copy gate exists in 23. The previous
 * published version is superseded; comms.template.published and an audit row with both actors are written. Not a
 * Decision Record (22 §3.1), but two-person by rule.
 */
import { CommsTemplatePublished } from '@pantheons/contracts/comms';
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { typeById } from '../infra/catalogue-repo';
import { currentStaffMemberId } from '../infra/staff';
import { publishVersion, versionById } from '../infra/templates-repo';
import { GetCopyGate } from '../infra/upstream';
import { hasAnyStaffRole, TEMPLATE_APPROVERS } from './authorize';

export const PublishTemplateVersion = defineCommand({
  name: 'comms.PublishTemplateVersion',
  input: z.object({ templateVersionId: z.uuid(), warningsNote: z.string().min(3).max(1000).nullable().default(null) }),
  output: z.object({ templateVersionId: z.uuid(), approverRole: z.enum(['comms_editor', 'legal_approver']) }),
  consequential: false,
  errors: [COMMS_ERRORS.approverIneligible.code, COMMS_ERRORS.gateUnknown.code, COMMS_ERRORS.warningsNoteRequired.code, COMMS_ERRORS.notInReview.code],
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_APPROVERS),
  handler: async (ctx, input) => {
    const v = await versionById(ctx.tx, input.templateVersionId);
    if (v === null) return fail(COMMS_ERRORS.notFound);
    if (v.status !== 'in_review') return fail(COMMS_ERRORS.notInReview);
    const staffId = await currentStaffMemberId(ctx.tx);
    if (staffId === null || staffId === v.createdBy) return fail({ ...COMMS_ERRORS.approverIneligible, details: { reason: 'author_cannot_publish' } });
    const roles = ctx.actor.staffRoles ?? [];
    const approverRole: 'comms_editor' | 'legal_approver' = v.isRightsTemplate ? 'legal_approver' : roles.includes('comms_editor') ? 'comms_editor' : 'legal_approver';
    if (!roles.includes(approverRole)) return fail({ ...COMMS_ERRORS.approverIneligible, details: { reason: v.isRightsTemplate ? 'rights_template_needs_legal' : 'role' } });
    if (v.lintStatus === 'warnings' && input.warningsNote === null) return fail(COMMS_ERRORS.warningsNoteRequired);
    for (const key of v.copyGateKeys) {
      const gate = await ctx.query(GetCopyGate, ctx.tx, { key });
      // 23 always answers (an unknown gate is `exists: false` with the pre-live variant), so there is no null case.
      if (!gate.ok || !gate.value.exists) return fail({ ...COMMS_ERRORS.gateUnknown, details: { key } });
    }
    const type = await typeById(ctx.tx, v.typeId);
    return ctx.asWriter('comms', async (w) => {
      if (!(await publishVersion(w, v.id, staffId, approverRole, input.warningsNote))) return fail(COMMS_ERRORS.notInReview);
      const e = await ctx.emit(CommsTemplatePublished, { template_id: formatTypedId('tpl', v.templateId), template_version_id: formatTypedId('tpv', v.id), type_key: v.typeKey, commitments: type?.commitments ?? [], approver_role: approverRole }, { aggregateId: v.templateId });
      if (!e.ok) return e;
      await ctx.recordAudit({ action: 'publish', objectType: 'template_version', objectId: v.id, details: { author_staff_id: v.createdBy, publisher_staff_id: staffId, approver_role: approverRole, type_key: v.typeKey } });
      return ok({ templateVersionId: v.id, approverRole });
    });
  },
});
