/**
 * Shared pieces of vetting commands: authorisation predicates (12 §6.1), the error helper, field-scope and conflict
 * checks (C8, Ops §0.5), and the decider role label (D-40: role, level and field, never a name).
 */
import { fail, type ActorContext, type CommandContext, type ErrorCode, type Result, type StaffRole } from '@pantheons/kernel';
import { VETTING_ERRORS, type VettingErrorName } from '../domain/errors';
import { sql } from '../infra/rows';
import { getApplication, type ApplicationRow } from '../infra/applications-repo';
import { getDraft, type DraftRow } from '../infra/decisions-repo';
import { getAttempt, type AttemptRow } from '../infra/attempts-repo';
import { getAiSummary, getScreening, type AiSummaryRow, type ScreeningRow } from '../infra/other-repos';
import { getBandScheme, getQualification, getVersion, type BandSchemeRow, type QualificationRow, type VersionRow } from '../infra/qualifications-repo';
import { callUpstream, GetConflictExclusions, GetTaxonomy, ListDeclaredConflicts } from '../infra/upstream';
import { computeConflictExclusions, subjectUserId } from '../infra/kernel';

export function vfail(name: VettingErrorName, details?: Record<string, unknown>): Result<never> {
  const e = VETTING_ERRORS[name];
  return fail({ code: e.code, category: e.category, ...(details !== undefined ? { details } : {}) });
}

export const errorsOf = (...names: VettingErrorName[]): ErrorCode[] => names.map((n) => VETTING_ERRORS[n].code);

/** A practitioner acting on their own record in a live session. */
export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined;
}

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && (actor.staffRoles ?? []).some((r) => (roles as readonly string[]).includes(r));
}

export function isSystemFor(actor: ActorContext, jobs: readonly string[]): boolean {
  return actor.kind === 'system' && (jobs.length === 0 || (actor.job !== undefined && jobs.includes(actor.job)));
}

/** `app.staff_can(permission, null, field)` in the database (00 §5.3): grant, field scope and aal2. */
export async function staffCan(ctx: CommandContext | { tx: CommandContext['tx'] }, permission: string, fieldId: string | null): Promise<boolean> {
  const rows = await sql(ctx.tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, null, ${fieldId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

/** True when the signed-in person is the applicant (a practitioner who also holds a staff grant, 12 §10.2). */
export async function isOwnApplication(ctx: { tx: CommandContext['tx']; actor: ActorContext }, practitionerId: string): Promise<boolean> {
  if (ctx.actor.userId === null) return false;
  const rows = await sql(ctx.tx)<{ p: string | null }[]>`select app.practitioner_id_for_user(${ctx.actor.userId}::uuid) as p`;
  return rows[0]?.p === practitionerId;
}

/**
 * Recomputes the case's exclusion set from the facts 18 cannot see for itself, then reads it back
 * (18 §4.4 step 2: "every assignment and every decision publish re-runs the computation"; 12 §1 lists
 * `standing.ComputeConflictExclusions` among the 18 calls this module makes).
 *
 * **Why the compute and not only the read.** 18 registering `application` and `qualification_attempt` makes the
 * query answerable; it does not make the answer true. With no source, every case answers an empty set, which a
 * conflict check reads as "nobody is excluded" — a fail-open that no test would notice. The facts are:
 * `declared_conflict` from 10's `ListDeclaredConflicts` (who has declared a conflict about this applicant), and
 * `is_subject` for the applicant themself, which is what blocks a practitioner who also holds a staff grant from
 * being assigned to their own application by someone else (12 §10.2). 10 is read **before** `asWriter`, as the
 * owner's RLS expects, and unavailable is a dependency failure, never an empty set.
 *
 * Only a staff or system actor recomputes: 10 lets a practitioner ask only what they themselves declared, so a
 * Referee grader (a practitioner actor, `IssueQualificationResult`) reads the set the `qa_lead` computed when it
 * assigned them, and 18 answers that caller only the rows that exclude them.
 */
async function refreshExclusions(ctx: CommandContext, caseType: 'application' | 'qualification_attempt', caseId: string, practitionerId: string): Promise<Result<void>> {
  if (ctx.actor.kind !== 'staff' && ctx.actor.kind !== 'system') return { ok: true, value: undefined };
  const declared = await callUpstream(ctx.query, ctx.tx, ListDeclaredConflicts, { practitionerId });
  if (!declared.available) return vfail('dependencyUnavailable', { query: 'iam.ListDeclaredConflicts', code: declared.code });
  await ctx.asWriter('vetting', async (w) => {
    const subject = await subjectUserId(w, practitionerId);
    const facts = [
      ...declared.value.map((d) => ({ userId: d.userId, rule: 'declared_conflict' })),
      ...(subject === null ? [] : [{ userId: subject, rule: 'is_subject' }]),
    ];
    if (facts.length > 0) await computeConflictExclusions(w, caseType, caseId, facts);
  });
  return { ok: true, value: undefined };
}

/**
 * The case's effective exclusion set, recomputed first (18 `GetConflictExclusions`). When 18 or 10 cannot answer,
 * the caller fails closed (18 §5.1: "else fail closed").
 */
export async function caseExclusions(ctx: CommandContext, caseType: 'application' | 'qualification_attempt', caseId: string, practitionerId: string): Promise<Result<readonly { userId: string; rule: string }[]>> {
  const refreshed = await refreshExclusions(ctx, caseType, caseId, practitionerId);
  if (!refreshed.ok) return refreshed;
  const answer = await callUpstream(ctx.query, ctx.tx, GetConflictExclusions, { caseType, caseId });
  if (!answer.available) return vfail('dependencyUnavailable', { query: 'standing.GetConflictExclusions', code: answer.code });
  return { ok: true, value: answer.value };
}

/**
 * Conflict exclusions for a human decision on an application or a qualification attempt. The applicant themself is
 * always excluded, whichever way the exclusion set reads.
 */
export async function conflictCheck(ctx: CommandContext, caseId: string, practitionerId: string, caseType: 'application' | 'qualification_attempt' = 'application'): Promise<Result<{ excluded: boolean }>> {
  if (await isOwnApplication(ctx, practitionerId)) return { ok: true, value: { excluded: true } };
  const set = await caseExclusions(ctx, caseType, caseId, practitionerId);
  if (!set.ok) return set;
  return { ok: true, value: { excluded: ctx.actor.userId !== null && set.value.some((e) => e.userId === ctx.actor.userId) } };
}

const ROLE_LABELS: Partial<Record<StaffRole, string>> = {
  vetting_reviewer: 'Vetting reviewer',
  qa_lead: 'QA lead',
  ts_lead: 'Trust and safety lead',
  supply_ops: 'Supply operations',
  legal_approver: 'Legal approver',
  appeals_reviewer: 'Appeals reviewer',
};

/** Field labels by id from 11's published taxonomy; null when 11 cannot answer. */
export async function fieldTaxonomy(ctx: { query: CommandContext['query']; tx: CommandContext['tx'] }): Promise<Map<string, { slug: string; label: string; parentId: string | null }> | null> {
  const answer = await callUpstream(ctx.query, ctx.tx, GetTaxonomy, {});
  if (!answer.available) return null;
  return new Map(answer.value.fields.map((f) => [f.id, { slug: f.slug, label: f.label, parentId: f.parentId ?? null }]));
}

/** The field and its ancestors' slugs (D-47 second-review fields match a field or its taxonomy parent). */
export function fieldLineage(taxonomy: Map<string, { slug: string; parentId: string | null }> | null, fieldId: string): string[] | null {
  if (taxonomy === null) return null;
  const out: string[] = [];
  let current: string | null = fieldId;
  for (let i = 0; current !== null && i < 5; i += 1) {
    const f = taxonomy.get(current);
    if (!f) break;
    out.push(f.slug);
    current = f.parentId;
  }
  return out.length > 0 ? out : null;
}

/** D-40 role label: "Vetting reviewer, Clinical Medicine". Staff are named by role and field, never by name. */
export function roleLabel(actor: ActorContext, fieldLabel: string | null, preferred: readonly StaffRole[] = ['vetting_reviewer', 'qa_lead', 'ts_lead']): string {
  const roles = (actor.staffRoles ?? []) as StaffRole[];
  const role = preferred.find((r) => roles.includes(r)) ?? roles[0];
  const label = (role !== undefined ? ROLE_LABELS[role] : undefined) ?? 'Staff reviewer';
  return fieldLabel ? `${label}, ${fieldLabel}` : label;
}

/** Typed ID helper for event payloads: our events carry database UUIDs (00 §9.1 allows either; R-001). */
export const asId = (uuid: string): string => uuid;

class SavepointRollback extends Error {
  constructor(readonly result: Result<never>) {
    super('savepoint rollback');
  }
}

/**
 * Runs one item of a bulk command in a SAVEPOINT: an error result (or a failing statement) rolls back that item
 * only and is returned, so the other items of the same command still commit (12 §5.1 ConfirmCapacityWaitlist
 * "per-item failures returned in details").
 */
export async function inSavepoint<T>(ctx: { tx: CommandContext['tx'] }, fn: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await sql(ctx.tx).savepoint(async () => {
      const r = await fn();
      if (!r.ok) throw new SavepointRollback(r);
      return r;
    });
  } catch (error) {
    if (error instanceof SavepointRollback) return error.result;
    return fail({ code: 'VETTING.DEPENDENCY_UNAVAILABLE', category: 'dependency', details: { reason: 'statement_failed' } });
  }
}

/**
 * Row locks for read-modify-write commands. `SELECT … FOR UPDATE` needs the UPDATE privilege, which only the writer
 * role holds, so the lock is taken as `writer_vetting`; it lasts until the command's transaction ends. Call outside
 * any `asWriter` scope (scopes cannot nest).
 */
export function lockApplication(ctx: CommandContext, applicationId: string): Promise<ApplicationRow | null> {
  return ctx.asWriter('vetting', (w) => getApplication(w, applicationId, { forUpdate: true }));
}

export function lockDraft(ctx: CommandContext, draftId: string): Promise<DraftRow | null> {
  return ctx.asWriter('vetting', (w) => getDraft(w, draftId, true));
}

export function lockAttempt(ctx: CommandContext, attemptId: string): Promise<AttemptRow | null> {
  return ctx.asWriter('vetting', (w) => getAttempt(w, attemptId, true));
}

export function lockQualification(ctx: CommandContext, qualificationId: string): Promise<QualificationRow | null> {
  return ctx.asWriter('vetting', (w) => getQualification(w, qualificationId, true));
}

export function lockQualificationVersion(ctx: CommandContext, versionId: string): Promise<VersionRow | null> {
  return ctx.asWriter('vetting', (w) => getVersion(w, versionId, true));
}

export function lockBandScheme(ctx: CommandContext, schemeId: string): Promise<BandSchemeRow | null> {
  return ctx.asWriter('vetting', (w) => getBandScheme(w, schemeId, true));
}

export function lockAiSummary(ctx: CommandContext, summaryId: string): Promise<AiSummaryRow | null> {
  return ctx.asWriter('vetting', (w) => getAiSummary(w, summaryId, true));
}

export function lockScreening(ctx: CommandContext, by: { id?: string; attemptId?: string; bookingRef?: string }): Promise<ScreeningRow | null> {
  return ctx.asWriter('vetting', (w) => getScreening(w, by, true));
}
