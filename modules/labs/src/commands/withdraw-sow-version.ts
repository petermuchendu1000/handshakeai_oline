/** `labs.WithdrawSowVersion` (13 §5.1.3, §3.7): a sent or changes-requested version is withdrawn with a reason; envelopes are voided by the envelope job. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getSow, getSowVersion, moveVersion } from '../infra/sow-repo';
import { isStaffWith, staffCan } from './_shared';

export const WithdrawSowVersion = defineCommand({
  name: 'labs.WithdrawSowVersion',
  input: z.object({ sowVersionId: z.uuid(), reason: z.string().trim().min(5).max(2000) }),
  output: z.object({ sowVersionId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'sow:write', version.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      if (!(await moveVersion(w, version.id, ['sent', 'changes_requested'], 'withdrawn', input.reason))) return labsFail('INVALID_TRANSITION', { status: version.status });
      const sow = await getSow(w, version.sowId);
      await ctx.recordAudit({ action: 'edit', objectType: 'sow_version', objectId: version.id, labOrgId: version.labOrgId, projectId: sow?.projectId ?? null, clientVisibility: 'visible', details: { status: 'withdrawn' } });
      return ok({ sowVersionId: version.id, status: 'withdrawn' as const });
    });
  },
});
