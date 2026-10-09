/**
 * comms.RequestTemplateChanges (22 §3.1 in_review → draft): an eligible approver sends a version back; a new draft
 * copies its content with the note, and the reviewed row becomes `superseded` without ever being published.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { currentStaffMemberId } from '../infra/staff';
import { insertDraft, supersedeVersion, versionById } from '../infra/templates-repo';
import { hasAnyStaffRole, TEMPLATE_APPROVERS } from './authorize';

export const RequestTemplateChanges = defineCommand({
  name: 'comms.RequestTemplateChanges',
  input: z.object({ templateVersionId: z.uuid(), note: z.string().min(3).max(500) }),
  output: z.object({ draftVersionId: z.uuid() }),
  consequential: false,
  errors: [COMMS_ERRORS.notInReview.code, COMMS_ERRORS.notFound.code],
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_APPROVERS),
  handler: async (ctx, input) => {
    const v = await versionById(ctx.tx, input.templateVersionId);
    if (v === null) return fail(COMMS_ERRORS.notFound);
    if (v.status !== 'in_review') return fail(COMMS_ERRORS.notInReview);
    const staffId = await currentStaffMemberId(ctx.tx);
    return ctx.asWriter('comms', async (w) => {
      if (!(await supersedeVersion(w, v.id, 'in_review'))) return fail(COMMS_ERRORS.notInReview);
      // The new draft keeps the original author so the second-person rule still applies to the eventual publisher.
      const draft = await insertDraft(w, v.templateId, v.createdBy, { ...v, changeNote: `Changes requested: ${input.note}`.slice(0, 500) });
      await ctx.recordAudit({ action: 'edit', objectType: 'template_version', objectId: v.id, details: { changes_requested: true, reviewer_staff_id: staffId, new_draft: draft.id } });
      return ok({ draftVersionId: draft.id });
    });
  },
});
