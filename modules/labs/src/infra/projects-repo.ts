/**
 * SQL for projects, the phase history, scopes and their steps, and workflows (13 §2.2; §3.3–§3.5, §3.12).
 * Writes run as writer_labs; reads in queries run as the actor (RLS).
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { ProjectPhase, ScopeStatus, ScopeStepKey } from '../domain/enums';
import { iso, isoReq, sqlOf } from './sql';

export interface ProjectRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly name: string;
  readonly codeName: string;
  readonly origin: string;
  readonly phase: ProjectPhase;
  readonly phaseEnteredAt: Instant;
  readonly isPaused: boolean;
  readonly pausedAt: Instant | null;
  readonly pauseReason: string | null;
  readonly pauseExpectedResumeOn: string | null;
  readonly pauseDecideByAt: Instant | null;
  readonly securityTier: string;
  readonly dataRegion: string;
  readonly contentRetentionDays: number;
  readonly contentDeletedAt: Instant | null;
  readonly timeZone: string;
  readonly plannedStartOn: string | null;
  readonly plannedEndOn: string | null;
  readonly deliveryLeadStaffUserId: string | null;
  readonly panelSpecConfirmedAt: Instant | null;
  readonly currentSowId: string | null;
  readonly poNumber: string | null;
  readonly archivedAt: Instant | null;
  readonly archiveReason: string | null;
  readonly lockVersion: number;
  readonly createdAt: Instant;
}

const PROJECT_COLUMNS = `id, lab_org_id, name, code_name, origin, phase, phase_entered_at, is_paused, paused_at, pause_reason,
  pause_expected_resume_on::text as pause_expected_resume_on, pause_decide_by_at, security_tier, data_region, content_retention_days,
  content_deleted_at, time_zone, planned_start_on::text as planned_start_on, planned_end_on::text as planned_end_on,
  delivery_lead_staff_user_id, panel_spec_confirmed_at, current_sow_id, po_number, archived_at, archive_reason, lock_version, created_at`;

interface ProjectDb {
  id: string; lab_org_id: string; name: string; code_name: string; origin: string; phase: ProjectPhase; phase_entered_at: Date; is_paused: boolean;
  paused_at: Date | null; pause_reason: string | null; pause_expected_resume_on: string | null; pause_decide_by_at: Date | null; security_tier: string;
  data_region: string; content_retention_days: number; content_deleted_at: Date | null; time_zone: string; planned_start_on: string | null;
  planned_end_on: string | null; delivery_lead_staff_user_id: string | null; panel_spec_confirmed_at: Date | null; current_sow_id: string | null;
  po_number: string | null; archived_at: Date | null; archive_reason: string | null; lock_version: number; created_at: Date;
}

export function toProject(r: ProjectDb): ProjectRow {
  return {
    id: r.id, labOrgId: r.lab_org_id, name: r.name, codeName: r.code_name, origin: r.origin, phase: r.phase, phaseEnteredAt: isoReq(r.phase_entered_at),
    isPaused: r.is_paused, pausedAt: iso(r.paused_at), pauseReason: r.pause_reason, pauseExpectedResumeOn: r.pause_expected_resume_on,
    pauseDecideByAt: iso(r.pause_decide_by_at), securityTier: r.security_tier, dataRegion: r.data_region, contentRetentionDays: r.content_retention_days,
    contentDeletedAt: iso(r.content_deleted_at), timeZone: r.time_zone, plannedStartOn: r.planned_start_on, plannedEndOn: r.planned_end_on,
    deliveryLeadStaffUserId: r.delivery_lead_staff_user_id, panelSpecConfirmedAt: iso(r.panel_spec_confirmed_at), currentSowId: r.current_sow_id,
    poNumber: r.po_number, archivedAt: iso(r.archived_at), archiveReason: r.archive_reason, lockVersion: r.lock_version, createdAt: isoReq(r.created_at),
  };
}

export async function getProject(tx: DbTransaction, projectId: string): Promise<ProjectRow | null> {
  const rows = await sqlOf(tx).unsafe<ProjectDb[]>(`select ${PROJECT_COLUMNS} from labs.projects where id = $1`, [projectId]);
  return rows[0] ? toProject(rows[0]) : null;
}

/** Row-locked read for commands that move the phase (00 §8.5). */
export async function lockProject(tx: DbTransaction, projectId: string): Promise<ProjectRow | null> {
  const rows = await sqlOf(tx).unsafe<ProjectDb[]>(`select ${PROJECT_COLUMNS} from labs.projects where id = $1 for update`, [projectId]);
  return rows[0] ? toProject(rows[0]) : null;
}

export async function listProjectsForOrg(tx: DbTransaction, labOrgId: string): Promise<ProjectRow[]> {
  const rows = await sqlOf(tx).unsafe<ProjectDb[]>(`select ${PROJECT_COLUMNS} from labs.projects where lab_org_id = $1 order by created_at desc`, [labOrgId]);
  return rows.map(toProject);
}

/** Every project the request may see (staff: grant client scope; RLS decides). */
export async function listVisibleProjects(tx: DbTransaction, limit: number): Promise<ProjectRow[]> {
  const rows = await sqlOf(tx).unsafe<ProjectDb[]>(`select ${PROJECT_COLUMNS} from labs.projects order by created_at desc limit $1`, [limit]);
  return rows.map(toProject);
}

export async function codeNameTaken(tx: DbTransaction, codeName: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from labs.projects where code_name = ${codeName}`;
  return rows.length > 0;
}

export async function insertProject(
  tx: DbTransaction,
  p: { labOrgId: string; name: string; codeName: string; origin: string; securityTier: string; dataRegion: string; contentRetentionDays: number; timeZone: string; deliveryLeadStaffUserId: string | null },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.projects (lab_org_id, name, code_name, origin, security_tier, data_region, content_retention_days, time_zone, delivery_lead_staff_user_id)
    values (${p.labOrgId}, ${p.name}, ${p.codeName}, ${p.origin}, ${p.securityTier}, ${p.dataRegion}, ${p.contentRetentionDays}, ${p.timeZone}, ${p.deliveryLeadStaffUserId})
    returning id`;
  return (rows[0] as { id: string }).id;
}

/** Conditional phase move (`where phase = expected`); the trigger mirrors §3.4. */
export async function setPhase(tx: DbTransaction, projectId: string, from: ProjectPhase, to: ProjectPhase, clearPause: boolean): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.projects
       set phase = ${to}, phase_entered_at = now(), lock_version = lock_version + 1,
           is_paused = case when ${clearPause} then false else is_paused end,
           paused_at = case when ${clearPause} then null else paused_at end,
           pause_reason = case when ${clearPause} then null else pause_reason end,
           pause_expected_resume_on = case when ${clearPause} then null else pause_expected_resume_on end,
           pause_decide_by_at = case when ${clearPause} then null else pause_decide_by_at end
     where id = ${projectId} and phase = ${from} and archived_at is null
    returning id`;
  return rows.length === 1;
}

export async function insertPhaseChange(
  tx: DbTransaction,
  c: {
    labOrgId: string; projectId: string; changeKind: 'phase' | 'pause' | 'resume' | 'archive'; fromPhase: ProjectPhase | null; toPhase: ProjectPhase | null;
    cause: 'command' | 'sow_sent' | 'sow_signed' | 'pilot_decided'; causeEventId: string | null; reasonCode: string | null; decisionRecordId: string | null;
    actorKind: 'lab_member' | 'staff' | 'system'; recordedBy: string | null;
  },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.project_phase_changes (lab_org_id, project_id, change_kind, from_phase, to_phase, cause, cause_event_id, reason_code,
                                            decision_record_id, actor_kind, recorded_by)
    values (${c.labOrgId}, ${c.projectId}, ${c.changeKind}, ${c.fromPhase}, ${c.toPhase}, ${c.cause}, ${c.causeEventId}, ${c.reasonCode},
            ${c.decisionRecordId}, ${c.actorKind}, ${c.recordedBy})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function phaseChangeExists(tx: DbTransaction, projectId: string, toPhase: ProjectPhase, causeEventId: string | null): Promise<boolean> {
  const rows = await sqlOf(tx)`
    select 1 from labs.project_phase_changes
     where project_id = ${projectId} and to_phase = ${toPhase} and cause_event_id is not distinct from ${causeEventId}::uuid`;
  return rows.length > 0;
}

export async function listPhaseChanges(tx: DbTransaction, projectId: string): Promise<{ id: string; changeKind: string; fromPhase: string | null; toPhase: string | null; cause: string; actorKind: string; recordedAt: Instant }[]> {
  const rows = await sqlOf(tx)<{ id: string; change_kind: string; from_phase: string | null; to_phase: string | null; cause: string; actor_kind: string; recorded_at: Date }[]>`
    select id, change_kind, from_phase, to_phase, cause, actor_kind, recorded_at from labs.project_phase_changes
     where project_id = ${projectId} order by recorded_at, id`;
  return rows.map((r) => ({ id: r.id, changeKind: r.change_kind, fromPhase: r.from_phase, toPhase: r.to_phase, cause: r.cause, actorKind: r.actor_kind, recordedAt: isoReq(r.recorded_at) }));
}

export async function setPause(
  tx: DbTransaction,
  projectId: string,
  p: { pausedAt: Instant; reason: string; expectedResumeOn: string | null; decideByAt: Instant },
): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.projects set is_paused = true, paused_at = ${p.pausedAt}, pause_reason = ${p.reason},
           pause_expected_resume_on = ${p.expectedResumeOn}::date, pause_decide_by_at = ${p.decideByAt}, lock_version = lock_version + 1
     where id = ${projectId} and not is_paused and phase in ('panel_forming','pilot','production')
    returning id`;
  return rows.length === 1;
}

export async function clearPause(tx: DbTransaction, projectId: string): Promise<{ pausedAt: Instant } | null> {
  const rows = await sqlOf(tx)<{ paused_at: Date }[]>`
    with old as (select paused_at from labs.projects where id = ${projectId} and is_paused for update)
    update labs.projects p set is_paused = false, paused_at = null, pause_reason = null, pause_expected_resume_on = null,
           pause_decide_by_at = null, lock_version = p.lock_version + 1
      from old where p.id = ${projectId}
    returning old.paused_at`;
  return rows[0] ? { pausedAt: isoReq(rows[0].paused_at) } : null;
}

export async function archiveProject(tx: DbTransaction, projectId: string, reason: string): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.projects set archived_at = now(), archive_reason = ${reason}, lock_version = lock_version + 1
     where id = ${projectId} and archived_at is null and phase in ('scoping','contracting')
    returning id`;
  return rows.length === 1;
}

export async function setPoNumber(tx: DbTransaction, projectId: string, lockVersion: number, poNumber: string | null): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.projects set po_number = ${poNumber}, lock_version = lock_version + 1
     where id = ${projectId} and lock_version = ${lockVersion} returning id`;
  return rows.length === 1;
}

export async function setPanelSpecConfirmed(tx: DbTransaction, projectId: string, at: Instant): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.projects set panel_spec_confirmed_at = least(coalesce(panel_spec_confirmed_at, ${at}), ${at})
     where id = ${projectId} returning id`;
  return rows.length === 1;
}

/** Copies the signed SOW's terms to the project at full execution (13 §4.3 step 5). */
export async function applySignedSow(tx: DbTransaction, projectId: string, sowId: string, securityTier: string, contentRetentionDays: number): Promise<void> {
  await sqlOf(tx)`update labs.projects set current_sow_id = ${sowId}, security_tier = ${securityTier}, content_retention_days = ${contentRetentionDays},
                  lock_version = lock_version + 1 where id = ${projectId}`;
}

export async function setCurrentSow(tx: DbTransaction, projectId: string, sowId: string): Promise<void> {
  await sqlOf(tx)`update labs.projects set current_sow_id = ${sowId} where id = ${projectId} and current_sow_id is null`;
}

/** Projects paused past their decide-by date without an event for this pause yet (job idempotency key). */
export async function pausesPastDeadline(tx: DbTransaction, limit: number): Promise<{ projectId: string; labOrgId: string; pausedAt: Instant; decideByAt: Instant }[]> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; paused_at: Date; pause_decide_by_at: Date }[]>`
    select p.id, p.lab_org_id, p.paused_at, p.pause_decide_by_at
      from labs.projects p
     where p.is_paused and p.pause_decide_by_at <= now()
       and not exists (select 1 from platform.outbox_events e
                        where e.type = 'labs.project.pause_deadline_reached' and e.aggregate_type = 'project' and e.aggregate_id = p.id
                          and (e.payload ->> 'paused_at')::timestamptz = p.paused_at)
     order by p.pause_decide_by_at limit ${limit}`;
  return rows.map((r) => ({ projectId: r.id, labOrgId: r.lab_org_id, pausedAt: isoReq(r.paused_at), decideByAt: isoReq(r.pause_decide_by_at) }));
}

// ---------------------------------------------------------------------------------------------------------------
// scopes and steps
// ---------------------------------------------------------------------------------------------------------------
export interface ScopeRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly status: ScopeStatus;
  readonly currentStep: string;
  readonly completionBps: number;
  readonly prefilledFromLeadId: string | null;
  readonly dpaAcceptedVersionId: string | null;
  readonly submittedAt: Instant | null;
  readonly reviewerStaffUserId: string | null;
  readonly returnedReason: string | null;
  readonly acceptedAt: Instant | null;
  readonly slaClockId: string | null;
  readonly lockVersion: number;
}

interface ScopeDb {
  id: string; lab_org_id: string; project_id: string; status: ScopeStatus; current_step: string; completion_bps: number; prefilled_from_lead_id: string | null;
  dpa_accepted_version_id: string | null; submitted_at: Date | null; reviewer_staff_user_id: string | null; returned_reason: string | null; accepted_at: Date | null;
  sla_clock_id: string | null; lock_version: number;
}

function toScope(r: ScopeDb): ScopeRow {
  return {
    id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, status: r.status, currentStep: r.current_step, completionBps: r.completion_bps,
    prefilledFromLeadId: r.prefilled_from_lead_id, dpaAcceptedVersionId: r.dpa_accepted_version_id, submittedAt: iso(r.submitted_at),
    reviewerStaffUserId: r.reviewer_staff_user_id, returnedReason: r.returned_reason, acceptedAt: iso(r.accepted_at), slaClockId: r.sla_clock_id, lockVersion: r.lock_version,
  };
}

export async function getScope(tx: DbTransaction, scopeId: string): Promise<ScopeRow | null> {
  const rows = await sqlOf(tx)<ScopeDb[]>`select * from labs.project_scopes where id = ${scopeId}`;
  return rows[0] ? toScope(rows[0]) : null;
}

export async function getScopeForProject(tx: DbTransaction, projectId: string): Promise<ScopeRow | null> {
  const rows = await sqlOf(tx)<ScopeDb[]>`select * from labs.project_scopes where project_id = ${projectId}`;
  return rows[0] ? toScope(rows[0]) : null;
}

export async function insertScope(tx: DbTransaction, s: { labOrgId: string; projectId: string; prefilledFromLeadId: string | null }): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.project_scopes (lab_org_id, project_id, prefilled_from_lead_id) values (${s.labOrgId}, ${s.projectId}, ${s.prefilledFromLeadId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export interface StepRow {
  readonly id: string;
  readonly stepKey: ScopeStepKey;
  readonly answers: Record<string, unknown>;
  readonly isComplete: boolean;
  readonly lockVersion: number;
  readonly updatedAt: Instant;
}

export async function insertStep(tx: DbTransaction, s: { labOrgId: string; scopeId: string; stepKey: ScopeStepKey; answers: Record<string, unknown>; isComplete: boolean }): Promise<void> {
  const sql = sqlOf(tx);
  await sql`insert into labs.project_scope_steps (lab_org_id, scope_id, step_key, answers, is_complete)
            values (${s.labOrgId}, ${s.scopeId}, ${s.stepKey}, ${sql.json(s.answers as never)}, ${s.isComplete})`;
}

export async function listSteps(tx: DbTransaction, scopeId: string): Promise<StepRow[]> {
  const rows = await sqlOf(tx)<{ id: string; step_key: ScopeStepKey; answers: Record<string, unknown>; is_complete: boolean; lock_version: number; updated_at: Date }[]>`
    select id, step_key, answers, is_complete, lock_version, updated_at from labs.project_scope_steps where scope_id = ${scopeId}`;
  return rows.map((r) => ({ id: r.id, stepKey: r.step_key, answers: r.answers, isComplete: r.is_complete, lockVersion: r.lock_version, updatedAt: isoReq(r.updated_at) }));
}

/** Optimistic per-step save (L-02 co-editing): null when `lock_version` is stale. */
export async function saveStep(tx: DbTransaction, scopeId: string, stepKey: ScopeStepKey, lockVersion: number, answers: Record<string, unknown>, isComplete: boolean): Promise<number | null> {
  const sql = sqlOf(tx);
  const rows = await sql<{ lock_version: number }[]>`
    update labs.project_scope_steps set answers = ${sql.json(answers as never)}, is_complete = ${isComplete}, lock_version = lock_version + 1
     where scope_id = ${scopeId} and step_key = ${stepKey} and lock_version = ${lockVersion}
    returning lock_version`;
  return rows[0]?.lock_version ?? null;
}

export async function updateScopeProgress(tx: DbTransaction, scopeId: string, currentStep: string, completionBps: number, dpaAcceptedVersionId: string | null): Promise<void> {
  await sqlOf(tx)`update labs.project_scopes set current_step = ${currentStep}, completion_bps = ${completionBps},
                  dpa_accepted_version_id = coalesce(${dpaAcceptedVersionId}::uuid, dpa_accepted_version_id), lock_version = lock_version + 1
                  where id = ${scopeId}`;
}

export async function moveScope(
  tx: DbTransaction,
  scopeId: string,
  expected: readonly ScopeStatus[],
  set: { status: ScopeStatus; submittedBy?: string | null; reviewer?: string | null; returnedReason?: string | null; accepted?: boolean; slaClockId?: string | null; submitted?: boolean },
): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.project_scopes
       set status = ${set.status},
           submitted_at = case when ${set.submitted ?? false} then now() else submitted_at end,
           submitted_by = case when ${set.submitted ?? false} then ${set.submittedBy ?? null}::uuid else submitted_by end,
           reviewer_staff_user_id = coalesce(${set.reviewer ?? null}::uuid, reviewer_staff_user_id),
           returned_reason = case when ${set.status} = 'returned' then ${set.returnedReason ?? null} else returned_reason end,
           accepted_at = case when ${set.accepted ?? false} then now() else accepted_at end,
           sla_clock_id = coalesce(${set.slaClockId ?? null}::uuid, sla_clock_id),
           lock_version = lock_version + 1
     where id = ${scopeId} and status = any(${expected as string[]}::text[])
    returning id`;
  return rows.length === 1;
}

// ---------------------------------------------------------------------------------------------------------------
// workflows
// ---------------------------------------------------------------------------------------------------------------
export async function insertWorkflow(tx: DbTransaction, labOrgId: string, projectId: string): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`insert into labs.workflows (lab_org_id, project_id) values (${labOrgId}, ${projectId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export interface WorkflowVersionRow {
  readonly id: string;
  readonly workflowId: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'active' | 'superseded';
  readonly graph: unknown;
  readonly sampleRateBps: number;
  readonly reworkCapRounds: number;
  readonly dualAuthoringBps: number;
  readonly blindFirst: boolean;
  readonly isValid: boolean;
  readonly validationErrors: unknown;
  readonly changeNote: string | null;
  readonly contentSha256: string;
  readonly activatedAt: Instant | null;
}

export async function insertWorkflowVersion(
  tx: DbTransaction,
  v: {
    labOrgId: string; workflowId: string; versionNo: number; status: 'draft' | 'active'; graph: unknown; sampleRateBps: number; reworkCapRounds: number;
    dualAuthoringBps: number; blindFirst: boolean; isValid: boolean; validationErrors: unknown; changeNote: string | null; contentSha256: string;
    activatedBy: string | null; decisionRecordId: string | null;
  },
): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`
    insert into labs.workflow_versions (lab_org_id, workflow_id, version_no, status, graph, sample_rate_bps, rework_cap_rounds, dual_authoring_bps,
      blind_first, is_valid, validation_errors, change_note, content_sha256, activated_at, activated_by, decision_record_id)
    values (${v.labOrgId}, ${v.workflowId}, ${v.versionNo}, ${v.status}, ${sql.json(v.graph as never)}, ${v.sampleRateBps}, ${v.reworkCapRounds},
      ${v.dualAuthoringBps}, ${v.blindFirst}, ${v.isValid}, ${sql.json(v.validationErrors as never)}, ${v.changeNote}, ${v.contentSha256},
      case when ${v.status} = 'active' then now() end, ${v.status === 'active' ? v.activatedBy : null}, ${v.decisionRecordId})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateWorkflowDraft(
  tx: DbTransaction,
  versionId: string,
  v: { graph: unknown; sampleRateBps: number; reworkCapRounds: number; dualAuthoringBps: number; blindFirst: boolean; isValid: boolean; validationErrors: unknown; changeNote: string | null; contentSha256: string },
): Promise<boolean> {
  const sql = sqlOf(tx);
  const rows = await sql`
    update labs.workflow_versions set graph = ${sql.json(v.graph as never)}, sample_rate_bps = ${v.sampleRateBps}, rework_cap_rounds = ${v.reworkCapRounds},
      dual_authoring_bps = ${v.dualAuthoringBps}, blind_first = ${v.blindFirst}, is_valid = ${v.isValid}, validation_errors = ${sql.json(v.validationErrors as never)},
      change_note = ${v.changeNote}, content_sha256 = ${v.contentSha256}
     where id = ${versionId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function activateWorkflowVersion(tx: DbTransaction, workflowId: string, versionId: string, activatedBy: string | null, decisionRecordId: string | null): Promise<boolean> {
  const sql = sqlOf(tx);
  await sql`update labs.workflow_versions set status = 'superseded' where workflow_id = ${workflowId} and status = 'active'`;
  const rows = await sql`update labs.workflow_versions set status = 'active', activated_at = now(), activated_by = ${activatedBy}, decision_record_id = ${decisionRecordId}
                          where id = ${versionId} and status = 'draft' returning id`;
  if (rows.length !== 1) return false;
  await sql`update labs.workflows set active_version_id = ${versionId}, is_platform_default = false, lock_version = lock_version + 1 where id = ${workflowId}`;
  return true;
}

export async function setWorkflowActive(tx: DbTransaction, workflowId: string, versionId: string): Promise<void> {
  await sqlOf(tx)`update labs.workflows set active_version_id = ${versionId} where id = ${workflowId}`;
}

export async function getWorkflowForProject(tx: DbTransaction, projectId: string): Promise<{ id: string; labOrgId: string; projectId: string; activeVersionId: string | null; isPlatformDefault: boolean } | null> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; project_id: string; active_version_id: string | null; is_platform_default: boolean }[]>`
    select id, lab_org_id, project_id, active_version_id, is_platform_default from labs.workflows where project_id = ${projectId}`;
  const r = rows[0];
  return r ? { id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, activeVersionId: r.active_version_id, isPlatformDefault: r.is_platform_default } : null;
}

export async function getWorkflow(tx: DbTransaction, workflowId: string): Promise<{ id: string; labOrgId: string; projectId: string; activeVersionId: string | null; isPlatformDefault: boolean } | null> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; project_id: string; active_version_id: string | null; is_platform_default: boolean }[]>`
    select id, lab_org_id, project_id, active_version_id, is_platform_default from labs.workflows where id = ${workflowId}`;
  const r = rows[0];
  return r ? { id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, activeVersionId: r.active_version_id, isPlatformDefault: r.is_platform_default } : null;
}

export async function listWorkflowVersions(tx: DbTransaction, workflowId: string): Promise<WorkflowVersionRow[]> {
  const rows = await sqlOf(tx)<
    { id: string; workflow_id: string; version_no: number; status: WorkflowVersionRow['status']; graph: unknown; sample_rate_bps: number; rework_cap_rounds: number;
      dual_authoring_bps: number; blind_first: boolean; is_valid: boolean; validation_errors: unknown; change_note: string | null; content_sha256: string; activated_at: Date | null }[]
  >`select id, workflow_id, version_no, status, graph, sample_rate_bps, rework_cap_rounds, dual_authoring_bps, blind_first, is_valid, validation_errors,
            change_note, content_sha256, activated_at from labs.workflow_versions where workflow_id = ${workflowId} order by version_no desc`;
  return rows.map((r) => ({
    id: r.id, workflowId: r.workflow_id, versionNo: r.version_no, status: r.status, graph: r.graph, sampleRateBps: r.sample_rate_bps,
    reworkCapRounds: r.rework_cap_rounds, dualAuthoringBps: r.dual_authoring_bps, blindFirst: r.blind_first, isValid: r.is_valid,
    validationErrors: r.validation_errors, changeNote: r.change_note, contentSha256: r.content_sha256, activatedAt: iso(r.activated_at),
  }));
}
