/**
 * `labs.SaveWorkflowVersion` (13 §5.1.5, §3.12, §4.12; L-06; C10, C20): v1 designer behind the flag
 * `labs.workflow_designer` (lab `workflow:write` saves drafts; the delivery lead saves and activates). Activation
 * needs a valid graph (blocking validation per node). During `pilot`/`production` a change to the sample rate, rework
 * cap or blind-first carries a DR (`STD-CHANGE/workflow_change`) and a `review_process` notice per engagement.
 */
import { LabsWorkflowVersionSaved } from '@pantheons/contracts/labs';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canonicalJson } from '../domain/canonical';
import { labsCodes, labsFail } from '../domain/errors';
import { lintReason } from '../domain/lint';
import { derivedWorkflowFacts, reviewTermsChanged, validateWorkflow, workflowGraphSchema, WORKFLOW_GRAPH_SCHEMA_VERSION } from '../domain/workflow';
import { listEngagementsForProject } from '../infra/engagements-repo';
import { sha256Hex } from '../infra/hash';
import { activateWorkflowVersion, getProject, getWorkflow, insertWorkflowVersion, listWorkflowVersions, updateWorkflowDraft } from '../infra/projects-repo';
import { guarded } from '../infra/sql';
import { isLabOrStaff, numberParam, requireAccess, tid } from './_shared';
import { issueInternalNotice } from './_notices';
import { staffingCounts } from './_staffing';

export const SaveWorkflowVersion = defineCommand({
  name: 'labs.SaveWorkflowVersion',
  input: z.object({
    workflowId: z.uuid(),
    graph: workflowGraphSchema,
    changeNote: z.string().trim().max(2000).nullable().default(null),
    activate: z.boolean().default(false),
    reasoning: z.string().trim().min(10).max(4000).nullable().default(null),
    noticeWhy: z.string().trim().min(10).max(2000).nullable().default(null),
  }),
  output: z.object({ workflowVersionId: z.uuid(), isValid: z.boolean(), validationErrors: z.array(z.object({ code: z.string(), nodeId: z.string().nullable() })), activated: z.boolean() }),
  consequential: false,
  errors: labsCodes('WORKFLOW_INVALID', 'FEATURE_DISABLED', 'REASON_LINT_FAILED'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const workflow = await getWorkflow(ctx.tx, input.workflowId);
    if (!workflow) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'workflow:write', staff: 'workflow:write' }, workflow.labOrgId, workflow.projectId);
    if (!access.ok) return access;
    const flags = await ctx.flags.evaluate(['labs.workflow_designer'] as const);
    if (flags['labs.workflow_designer'] !== true) return labsFail('FEATURE_DISABLED', { flag: 'labs.workflow_designer' });
    if (input.activate && access.value !== 'staff') return labsFail('FORBIDDEN', { activate: 'delivery_lead' });
    const cap = await numberParam(ctx, 'quality.rework_cap_rounds');
    if (!cap.ok) return cap;
    const errors = validateWorkflow(input.graph, cap.value.value);
    if (input.activate && errors.length > 0) return labsFail('WORKFLOW_INVALID', { errors });
    const facts = derivedWorkflowFacts(input.graph);
    const contentSha256 = await sha256Hex(canonicalJson({ graph: input.graph, v: WORKFLOW_GRAPH_SCHEMA_VERSION }));
    const project = await getProject(ctx.tx, workflow.projectId);
    if (!project) return labsFail('NOT_FOUND');
    const versions = await listWorkflowVersions(ctx.tx, workflow.id);
    const active = versions.find((v) => v.status === 'active') ?? null;
    const duringWork = project.phase === 'pilot' || project.phase === 'production';
    const termsChanged = reviewTermsChanged(active, facts);
    const needsDecision = input.activate && duringWork && termsChanged;
    if (needsDecision && (input.reasoning === null || input.noticeWhy === null || (input.changeNote ?? '').length === 0)) return labsFail('WORKFLOW_INVALID', { missing: 'change_request' });
    if (needsDecision && lintReason(input.noticeWhy as string).length > 0) return labsFail('REASON_LINT_FAILED');
    const engagements = needsDecision ? (await listEngagementsForProject(ctx.tx, project.id)).filter((e) => e.status === 'open' || e.status === 'closed') : [];
    const counts = await staffingCounts(ctx, engagements);
    if (!counts.ok) return counts;
    return ctx.asWriter('labs', async (w) => {
      const draft = versions.find((v) => v.status === 'draft') ?? null;
      let versionId: string;
      const row = { graph: input.graph, ...facts, isValid: errors.length === 0, validationErrors: errors, changeNote: input.changeNote, contentSha256 };
      if (draft) {
        if (!(await updateWorkflowDraft(w, draft.id, row))) return labsFail('CONFLICT');
        versionId = draft.id;
      } else {
        versionId = await insertWorkflowVersion(w, { labOrgId: workflow.labOrgId, workflowId: workflow.id, versionNo: (versions[0]?.versionNo ?? 0) + 1, status: 'draft', ...row, activatedBy: null, decisionRecordId: null });
      }
      if (!input.activate) {
        await ctx.recordAudit({ action: 'edit', objectType: 'workflow_version', objectId: versionId, labOrgId: workflow.labOrgId, projectId: workflow.projectId, details: { valid: errors.length === 0 } });
        return ok({ workflowVersionId: versionId, isValid: errors.length === 0, validationErrors: errors, activated: false });
      }
      let decisionRecordId: string | null = null;
      if (needsDecision) {
        const dr = await ctx.recordDecision({ action: 'STD-CHANGE/workflow_change', reasonCode: 'STD-CHANGE/workflow_change', reasoning: input.reasoning as string, subject: { type: 'workflow_version', id: versionId }, labOrgId: workflow.labOrgId, commitments: ['C10', 'C1'] });
        if (!dr.ok) return dr;
        decisionRecordId = toUuid(dr.value.decisionRecordId);
      }
      const activated = await guarded(w, async () => activateWorkflowVersion(w, workflow.id, versionId, ctx.actor.userId, decisionRecordId));
      if (!activated.ok) return activated;
      if (!activated.value) return labsFail('WORKFLOW_INVALID');
      for (const e of engagements) {
        const n = await issueInternalNotice(ctx, w, {
          labOrgId: workflow.labOrgId, engagementId: e.id, timeZone: e.timeZone, noticeType: 'review_process', title: 'How your work is reviewed is changing',
          whatChanges: `Referee review sample: ${facts.sampleRateBps / 100}% of items; rework rounds before a second Referee: ${facts.reworkCapRounds}.`,
          why: input.noticeWhy as string, options: ['accept', 'ask_question'], effectiveAt: ctx.now, requiresAcknowledgement: true, decisionRecordId, recipientCount: counts.value.get(e.id)?.activePlacements ?? 0,
        });
        if (!n.ok) return n;
      }
      const emitted = await ctx.emit(LabsWorkflowVersionSaved, { workflow_version_id: tid('wfv', versionId), project_id: tid('prj', workflow.projectId), sample_rate_bps: facts.sampleRateBps, rework_cap_rounds: facts.reworkCapRounds, blind_first: facts.blindFirst }, { aggregateId: versionId, tenantId: workflow.labOrgId, decisionRecordId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'workflow_version', objectId: versionId, labOrgId: workflow.labOrgId, projectId: workflow.projectId, decisionRecordId, clientVisibility: 'visible', details: { activated: true } });
      return ok({ workflowVersionId: versionId, isValid: true, validationErrors: [], activated: true });
    });
  },
});
