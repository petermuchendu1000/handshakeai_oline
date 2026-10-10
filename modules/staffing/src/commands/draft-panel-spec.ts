/**
 * staffing.DraftPanelSpec (14 §3.5, §4.4; L-07). A lab project manager, admin or researcher (or a delivery lead on
 * the lab's behalf, audited) drafts the project's practitioner requirements. Requirements only, never individuals
 * (C20, I-6): the input has no practitioner field.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isLabMember, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { callExternal, LabsGetProject } from '../infra/external';
import { labCan, staffCan } from '../infra/scope';
import { insertSpec, specsOfProject, writeChildren } from '../infra/specs-repo';
import { compositionWithin100, specBodySchema } from './_spec-input';

const OPEN_PHASES = ['contracting', 'panel_forming', 'pilot', 'production'];

export const DraftPanelSpec = defineCommand({
  name: 'staffing.DraftPanelSpec',
  input: specBodySchema.extend({ projectId: z.uuid() }),
  output: z.object({ panelSpecId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: [STAFFING_ERRORS.validation.code, STAFFING_ERRORS.conflict.code],
  authorize: either(isLabMember, staff('delivery_lead')),
  handler: async (ctx, input) => {
    const project = await callExternal(ctx, LabsGetProject, { projectId: input.projectId });
    if (!project.ok) return project;
    const labOrgId = project.value.project.labOrgId;
    const allowed = ctx.actor.kind === 'lab_member' ? ctx.actor.labOrgId === labOrgId && (await labCan(ctx.tx, labOrgId, 'panel_specs:read')) : await staffCan(ctx.tx, 'matching:read', labOrgId);
    if (!allowed) return fail(STAFFING_ERRORS.forbidden);
    if (!OPEN_PHASES.includes(project.value.project.phase)) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'project_phase', phase: project.value.project.phase } });
    if (!compositionWithin100(input.compositionTargets)) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'composition_over_100' } });
    const existing = await specsOfProject(ctx.tx, input.projectId);
    if (existing.some((s) => s.status === 'draft')) return fail({ ...STAFFING_ERRORS.conflict, details: { reason: 'draft_exists' } });
    const versionNo = (existing[0]?.versionNo ?? 0) + 1;
    return ctx.asWriter('staffing', async (w) => {
      const id = await insertSpec(w, { labOrgId, projectId: input.projectId, versionNo, placesNeeded: input.placesNeeded, targetReadyOn: input.targetReadyOn, supersedesId: null, changeNoteSha256: null });
      await writeChildren(w, { id, labOrgId }, input.rows, input.compositionTargets.map((t) => ({ dimension: 'practice_setting' as const, ...t })));
      await ctx.recordAudit({ action: 'create', objectType: 'panel_spec', objectId: id, labOrgId, details: { version_no: versionNo, on_behalf: ctx.actor.kind === 'staff' } });
      return ok({ panelSpecId: id, versionNo });
    });
  },
});
