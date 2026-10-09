/**
 * labs.GetTrainingModule and labs.GetWorkflow (13 §5.2, §4.11, §4.12; E-21, E-20, L-06, A-07). Training is read by
 * engaged practitioners (published modules of a Standard they can read, RLS) and staff; the knowledge check is
 * returned without any scoring (13 §4.11). The workflow shows active and draft versions with validation errors.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetTrainingModule, GetWorkflow } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { getStandard, getStandardVersion, getTrainingModule, listTrainingModules, type TrainingModuleRow } from '../infra/standards-repo';
import { getWorkflowForProject, listWorkflowVersions } from '../infra/projects-repo';
import { isLabOrStaff, isPractitioner, isStaff, isSystemActor } from '../commands/_shared';
import { projectFor, tenantAccess } from './_access';

export const getTrainingModuleQuery = defineQuery(GetTrainingModule, {
  authorize: (a, input) => (isPractitioner(a) || isStaff(a)) && (input.trainingModuleId !== undefined || input.standardVersionId !== undefined),
  handler: async (ctx, input) => {
    let modules: TrainingModuleRow[];
    if (input.trainingModuleId) {
      const m = await getTrainingModule(ctx.tx, input.trainingModuleId);
      modules = m ? [m] : [];
    } else {
      modules = await listTrainingModules(ctx.tx, input.standardVersionId as string);
    }
    if (input.kind) modules = modules.filter((m) => m.kind === input.kind);
    const out = [];
    for (const m of modules) {
      const v = await getStandardVersion(ctx.tx, m.standardVersionId);
      const s = v ? await getStandard(ctx.tx, v.standardId) : null;
      if (!v || !s) continue;
      const access = await tenantAccess(ctx, s.labOrgId, s.projectId, { staff: 'standards:read', practitioner: true });
      if (!access.ok) return access;
      if (access.value === 'practitioner' && m.status !== 'published') continue;
      out.push({
        trainingModuleId: m.id, standardVersionId: v.id, versionLabel: v.versionLabel, standardTitle: s.title, kind: m.kind, title: m.title, status: m.status,
        lessons: m.lessons, knowledgeCheck: m.knowledgeCheck, estimateMinSeconds: m.estimateMinSeconds, estimateMaxSeconds: m.estimateMaxSeconds, capSeconds: m.capSeconds,
        isRequired: m.isRequired, publishedAt: m.publishedAt,
      });
    }
    if (input.trainingModuleId && out.length === 0) return labsFail('NOT_FOUND');
    return ok({ modules: out });
  },
});

export const getWorkflowQuery = defineQuery(GetWorkflow, {
  authorize: (a) => isLabOrStaff(a) || isSystemActor(a),
  handler: async (ctx, input) => {
    const access = await projectFor(ctx, input.projectId, { lab: 'projects:read', staff: 'projects:read', system: true });
    if (!access.ok) return access;
    const workflow = await getWorkflowForProject(ctx.tx, input.projectId);
    if (!workflow) return labsFail('NOT_FOUND');
    const flags = await ctx.flags.evaluate(['labs.workflow_designer'] as const);
    const versions = await listWorkflowVersions(ctx.tx, workflow.id);
    return ok({
      workflowId: workflow.id,
      isPlatformDefault: workflow.isPlatformDefault,
      designerEnabled: flags['labs.workflow_designer'] === true,
      versions: versions
        .filter((v) => v.status !== 'superseded' || access.value.audience !== 'lab')
        .map((v) => ({ workflowVersionId: v.id, versionNo: v.versionNo, status: v.status, graph: v.graph, sampleRateBps: v.sampleRateBps, reworkCapRounds: v.reworkCapRounds, dualAuthoringBps: v.dualAuthoringBps, blindFirst: v.blindFirst, isValid: v.isValid, validationErrors: v.validationErrors, changeNote: v.changeNote, activatedAt: v.activatedAt })),
    });
  },
});
