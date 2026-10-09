/**
 * staffing.RequestPanelSpecChange (14 §3.5, §5.1; L-07): copies the confirmed version into a new draft with the
 * lab's note (hash; the delivery lead is told by 22). In-flight offers keep their terms.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isLabMember } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { sha256Text } from '../infra/db';
import { labCan } from '../infra/scope';
import { findSpec, insertSpec, requirementsOf, specsOfProject, targetsOf, writeChildren } from '../infra/specs-repo';

export const RequestPanelSpecChange = defineCommand({
  name: 'staffing.RequestPanelSpecChange',
  input: z.object({ panelSpecId: z.uuid(), note: z.string().trim().min(1).max(2000) }),
  output: z.object({ panelSpecId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: [STAFFING_ERRORS.conflict.code],
  authorize: isLabMember,
  handler: async (ctx, input) => {
    const spec = await findSpec(ctx.tx, input.panelSpecId);
    if (!spec || spec.labOrgId !== ctx.actor.labOrgId) return fail(STAFFING_ERRORS.notFound);
    if (!(await labCan(ctx.tx, spec.labOrgId, 'panel_specs:write'))) return fail(STAFFING_ERRORS.forbidden);
    if (spec.status !== 'confirmed') return fail(STAFFING_ERRORS.invalidTransition);
    const all = await specsOfProject(ctx.tx, spec.projectId);
    if (all.some((s) => s.status === 'draft')) return fail({ ...STAFFING_ERRORS.conflict, details: { reason: 'draft_exists' } });
    const rows = await requirementsOf(ctx.tx, spec.id);
    const targets = await targetsOf(ctx.tx, spec.id);
    return ctx.asWriter('staffing', async (w) => {
      const versionNo = (all[0]?.versionNo ?? spec.versionNo) + 1;
      const id = await insertSpec(w, { labOrgId: spec.labOrgId, projectId: spec.projectId, versionNo, placesNeeded: spec.placesNeeded, targetReadyOn: spec.targetReadyOn, supersedesId: spec.id, changeNoteSha256: await sha256Text(w, input.note) });
      await writeChildren(w, { id, labOrgId: spec.labOrgId }, rows, targets);
      await ctx.recordAudit({ action: 'create', objectType: 'panel_spec', objectId: id, labOrgId: spec.labOrgId, details: { change_request: true, version_no: versionNo } });
      return ok({ panelSpecId: id, versionNo });
    });
  },
});
