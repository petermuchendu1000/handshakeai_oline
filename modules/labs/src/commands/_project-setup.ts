/**
 * Creating a project (13 §3.3, §3.4, §4.12): one project in `scoping`, its scope with six step rows (prefilled from a
 * lead when converting), and the platform default workflow seeded active and read-only (MVP). Shared by
 * CreateProjectScope, ConvertLead and CreateProject; runs inside the caller's writer callback.
 */
import { LabsProjectCreated } from '@pantheons/contracts/labs';
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { canonicalJson } from '../domain/canonical';
import { SCOPE_STEP_KEYS, type ScopeStepKey } from '../domain/enums';
import { codeNameFrom } from '../domain/project';
import { completionBps, missingForStep, resumeStep, scopeStepSchemas, type ScopeAnswers } from '../domain/scope';
import { defaultWorkflowGraph, derivedWorkflowFacts, validateWorkflow, WORKFLOW_GRAPH_SCHEMA_VERSION } from '../domain/workflow';
import { sha256Hex } from '../infra/hash';
import { codeNameTaken, insertProject, insertScope, insertStep, insertWorkflow, insertWorkflowVersion, setWorkflowActive, updateScopeProgress } from '../infra/projects-repo';
import { newId } from '../infra/standards-repo';
import { tid } from './_shared';

export interface ProjectSetupInput {
  readonly labOrgId: string;
  readonly name: string;
  readonly codeName: string | null;
  readonly origin: 'lab_portal' | 'lead_conversion' | 'internal';
  readonly securityTier: string;
  readonly dataRegion: string;
  readonly timeZone: string;
  readonly deliveryLeadStaffUserId: string | null;
  readonly withScope: boolean;
  readonly prefill: Partial<ScopeAnswers>;
  readonly prefilledFromLeadId: string | null;
  readonly defaultRetentionDays: number;
  readonly reworkCapRounds: number;
}

/** A free staff-facing code name derived from fresh random ids (no Math.random in commands). */
async function freeCodeName(w: DbTransaction): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = (await newId(w)).replace(/-/g, '');
    const r1 = Number.parseInt(id.slice(-8, -4), 16) / 0x10000;
    const r2 = Number.parseInt(id.slice(-4), 16) / 0x10000;
    const name = codeNameFrom(r1, r2);
    if (!(await codeNameTaken(w, name))) return name;
  }
  return `Project-${(await newId(w)).slice(-12)}`;
}

export async function setUpProject(ctx: CommandContext, w: DbTransaction, p: ProjectSetupInput): Promise<Result<{ projectId: string; scopeId: string | null; workflowId: string; codeName: string }>> {
  const codeName = p.codeName ?? (await freeCodeName(w));
  const projectId = await insertProject(w, {
    labOrgId: p.labOrgId, name: p.name, codeName, origin: p.origin, securityTier: p.securityTier, dataRegion: p.dataRegion,
    contentRetentionDays: p.defaultRetentionDays, timeZone: p.timeZone, deliveryLeadStaffUserId: p.deliveryLeadStaffUserId,
  });
  let scopeId: string | null = null;
  if (p.withScope) {
    scopeId = await insertScope(w, { labOrgId: p.labOrgId, projectId, prefilledFromLeadId: p.prefilledFromLeadId });
    const complete: Partial<Record<ScopeStepKey, boolean>> = {};
    for (const key of SCOPE_STEP_KEYS) {
      const parsed = scopeStepSchemas[key].safeParse(p.prefill[key] ?? {});
      const answers = (parsed.success ? parsed.data : {}) as Record<string, unknown>;
      const isComplete = missingForStep(key, answers as never).length === 0;
      complete[key] = isComplete;
      await insertStep(w, { labOrgId: p.labOrgId, scopeId, stepKey: key, answers, isComplete });
    }
    await updateScopeProgress(w, scopeId, resumeStep(complete), completionBps(SCOPE_STEP_KEYS.map((k) => complete[k] === true)), null);
  }
  // MVP: the platform default workflow, seeded active (13 §3.12 "system seed at project creation").
  const workflowId = await insertWorkflow(w, p.labOrgId, projectId);
  const graph = defaultWorkflowGraph(p.reworkCapRounds);
  const facts = derivedWorkflowFacts(graph);
  const errors = validateWorkflow(graph, p.reworkCapRounds);
  const versionId = await insertWorkflowVersion(w, {
    labOrgId: p.labOrgId, workflowId, versionNo: 1, status: 'active', graph, ...facts, isValid: errors.length === 0, validationErrors: errors,
    changeNote: null, contentSha256: await sha256Hex(canonicalJson({ graph, v: WORKFLOW_GRAPH_SCHEMA_VERSION })), activatedBy: ctx.actor.userId, decisionRecordId: null,
  });
  await setWorkflowActive(w, workflowId, versionId);
  const emitted = await ctx.emit(LabsProjectCreated, { project_id: tid('prj', projectId), lab_org_id: tid('lab', p.labOrgId), origin: p.origin }, { aggregateId: projectId, tenantId: p.labOrgId });
  if (!emitted.ok) return emitted;
  await ctx.recordAudit({ action: 'create', objectType: 'project', objectId: projectId, labOrgId: p.labOrgId, projectId, details: { origin: p.origin } });
  return ok({ projectId, scopeId, workflowId, codeName });
}
