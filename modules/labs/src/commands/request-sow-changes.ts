/** `labs.RequestSowChanges` (13 §5.1.3, §3.7): `sent → changes_requested` with a change-request comment; Sign locks for that version. */
import { LabsSowChangesRequested } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { clauseKeySchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { getSow, getSowVersion, insertSowComment, moveVersion } from '../infra/sow-repo';
import { actorKindOf, isLabOrStaff, requireAccess, tid, userOf } from './_shared';

export const RequestSowChanges = defineCommand({
  name: 'labs.RequestSowChanges',
  input: z.object({ sowVersionId: z.uuid(), summary: z.string().trim().min(5).max(5000), clauseKey: clauseKeySchema.default('general') }),
  output: z.object({ sowVersionId: z.uuid(), status: z.literal('changes_requested') }),
  consequential: false,
  errors: labsCodes('SOW_NOT_SENT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const sow = await getSow(ctx.tx, version.sowId);
    if (!sow) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'sow_comments:write', staff: 'sow_comments:write' }, version.labOrgId, sow.projectId);
    if (!access.ok) return access;
    if (version.status !== 'sent') return labsFail('SOW_NOT_SENT', { status: version.status });
    return ctx.asWriter('labs', async (w) => {
      if (!(await moveVersion(w, version.id, ['sent'], 'changes_requested'))) return labsFail('SOW_NOT_SENT');
      await insertSowComment(w, { labOrgId: version.labOrgId, sowVersionId: version.id, clauseKey: input.clauseKey, parentCommentId: null, authorUserId: userOf(ctx.actor), authorActorKind: actorKindOf(ctx.actor) === 'staff' ? 'staff' : 'lab_member', body: input.summary, isChangeRequest: true });
      const emitted = await ctx.emit(LabsSowChangesRequested, { sow_id: tid('sowd', sow.id), sow_version_id: tid('sow', version.id) }, { aggregateId: sow.id, tenantId: sow.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'sow_version', objectId: version.id, labOrgId: version.labOrgId, projectId: sow.projectId, details: { status: 'changes_requested' } });
      return ok({ sowVersionId: version.id, status: 'changes_requested' as const });
    });
  },
});
