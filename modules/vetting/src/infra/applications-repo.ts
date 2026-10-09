/**
 * SQL for application intents, applications, checklist steps and the timeline (12 §2.2). Reads run in the caller's
 * role (RLS: owner, field-scoped staff, system); writes run as `writer_vetting` inside `ctx.asWriter`.
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { ApplicationSource, ApplicationStatus, BlockedReason, PlannedStep, StepRequirement, StepStatus } from '../domain/application';
import type { ApplicationEventFacts, StepGroup, StepKind } from '../domain/schemas';
import { at, sql } from './rows';

// ---- application_intents ---------------------------------------------------------------------------------------

export interface IntentInput {
  readonly emailSha256: string;
  readonly targetType: 'engagement' | 'panel';
  readonly engagementId: string | null;
  readonly panelId: string | null;
  readonly displayName: string;
  readonly linkedinUrl: string | null;
  readonly declaresNoLinkedin: boolean;
  readonly registryUrl: string | null;
  readonly agreementVersionId: string;
  readonly source: ApplicationSource;
  readonly expiresAt: Instant;
}

/** Upsert on (email hash, target) among unconverted intents (12 §5.1 idempotency). */
export async function upsertIntent(writer: DbTransaction, i: IntentInput): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`
    insert into vetting.application_intents (email_sha256, target_type, engagement_id, panel_id, display_name, linkedin_url,
      declares_no_linkedin, registry_url, agreement_version_id, eligibility_ack, source, expires_at)
    values (${i.emailSha256}, ${i.targetType}, ${i.engagementId}, ${i.panelId}, ${i.displayName}, ${i.linkedinUrl},
      ${i.declaresNoLinkedin}, ${i.registryUrl}, ${i.agreementVersionId}, true, ${i.source}, ${i.expiresAt})
    on conflict (email_sha256, target_type, coalesce(engagement_id, '00000000-0000-0000-0000-000000000000'::uuid),
                 coalesce(panel_id, '00000000-0000-0000-0000-000000000000'::uuid)) where converted_application_id is null
    do update set display_name = excluded.display_name, linkedin_url = excluded.linkedin_url,
      declares_no_linkedin = excluded.declares_no_linkedin, registry_url = excluded.registry_url,
      agreement_version_id = excluded.agreement_version_id, source = excluded.source, expires_at = excluded.expires_at
    returning id`;
  return rows[0]?.id as string;
}

export interface IntentRow {
  readonly id: string;
  readonly targetType: 'engagement' | 'panel';
  readonly engagementId: string | null;
  readonly panelId: string | null;
  readonly displayName: string;
  readonly linkedinUrl: string | null;
  readonly registryUrl: string | null;
  readonly source: ApplicationSource;
  readonly expiresAt: Instant;
}

/** Unexpired, unconverted intents of an email hash (system role). */
export async function openIntentsForEmail(tx: DbTransaction, emailSha256: string, now: Instant): Promise<IntentRow[]> {
  const rows = await sql(tx)<{ id: string; target_type: 'engagement' | 'panel'; engagement_id: string | null; panel_id: string | null; display_name: string; linkedin_url: string | null; registry_url: string | null; source: ApplicationSource; expires_at: Date }[]>`
    select id, target_type, engagement_id, panel_id, display_name, linkedin_url, registry_url, source, expires_at
      from vetting.application_intents
     where email_sha256 = ${emailSha256} and converted_application_id is null and expires_at > ${now}
     order by created_at`;
  return rows.map((r) => ({ id: r.id, targetType: r.target_type, engagementId: r.engagement_id, panelId: r.panel_id, displayName: r.display_name, linkedinUrl: r.linkedin_url, registryUrl: r.registry_url, source: r.source, expiresAt: at(r.expires_at) as Instant }));
}

export async function markIntentConverted(writer: DbTransaction, intentId: string, applicationId: string): Promise<void> {
  await sql(writer)`update vetting.application_intents set converted_application_id = ${applicationId} where id = ${intentId} and converted_application_id is null`;
}

/** `vetting.purge_application_intents` (app_retention): expired or converted intents. */
export async function deleteExpiredIntents(retention: DbTransaction, now: Instant, limit: number): Promise<string[]> {
  const rows = await sql(retention)<{ id: string }[]>`
    delete from vetting.application_intents where id in (
      select id from vetting.application_intents where expires_at <= ${now} or converted_application_id is not null limit ${limit})
    returning id`;
  return rows.map((r) => r.id);
}

// ---- applications ----------------------------------------------------------------------------------------------

export interface ApplicationRow {
  readonly id: string;
  readonly ref: string;
  readonly practitionerId: string;
  readonly targetType: 'engagement' | 'panel';
  readonly engagementId: string | null;
  readonly panelId: string;
  readonly fieldId: string;
  readonly status: ApplicationStatus;
  readonly blockedReason: BlockedReason | null;
  readonly checklistVersion: number;
  readonly completedAt: Instant | null;
  readonly slaClockId: string | null;
  readonly decisionDueOn: string | null;
  readonly isOverdue: boolean;
  readonly assignedTo: string | null;
  readonly currentDecisionId: string | null;
  readonly withdrawnAt: Instant | null;
  readonly source: ApplicationSource;
  readonly createdAt: Instant;
  readonly lockVersion: number;
}

type AppSqlRow = {
  id: string; ref: string; practitioner_id: string; target_type: 'engagement' | 'panel'; engagement_id: string | null; panel_id: string; field_id: string;
  status: ApplicationStatus; blocked_reason: BlockedReason | null; checklist_version: number; completed_at: Date | null; sla_clock_id: string | null;
  decision_due_on: string | null; is_overdue: boolean; assigned_to: string | null; current_decision_id: string | null; withdrawn_at: Date | null;
  source: ApplicationSource; created_at: Date; lock_version: number;
};

const APP_COLUMNS = `id, ref, practitioner_id, target_type, engagement_id, panel_id, field_id, status, blocked_reason, checklist_version,
  completed_at, sla_clock_id, decision_due_on::text as decision_due_on, is_overdue, assigned_to, current_decision_id, withdrawn_at, source,
  created_at, lock_version`;

function mapApp(r: AppSqlRow): ApplicationRow {
  return {
    id: r.id, ref: r.ref, practitionerId: r.practitioner_id, targetType: r.target_type, engagementId: r.engagement_id, panelId: r.panel_id,
    fieldId: r.field_id, status: r.status, blockedReason: r.blocked_reason, checklistVersion: r.checklist_version, completedAt: at(r.completed_at),
    slaClockId: r.sla_clock_id, decisionDueOn: r.decision_due_on, isOverdue: r.is_overdue, assignedTo: r.assigned_to,
    currentDecisionId: r.current_decision_id, withdrawnAt: at(r.withdrawn_at), source: r.source, createdAt: at(r.created_at) as Instant, lockVersion: r.lock_version,
  };
}

export async function getApplication(tx: DbTransaction, applicationId: string, options: { forUpdate?: boolean } = {}): Promise<ApplicationRow | null> {
  const s = sql(tx);
  const rows = await s.unsafe<AppSqlRow[]>(`select ${APP_COLUMNS} from vetting.applications where id = $1${options.forUpdate ? ' for update' : ''}`, [applicationId]);
  return rows[0] ? mapApp(rows[0]) : null;
}

export async function getApplicationByRef(tx: DbTransaction, ref: string): Promise<ApplicationRow | null> {
  const rows = await sql(tx).unsafe<AppSqlRow[]>(`select ${APP_COLUMNS} from vetting.applications where ref = $1`, [ref]);
  return rows[0] ? mapApp(rows[0]) : null;
}

export async function listApplicationsOf(tx: DbTransaction, practitionerId: string, onlyOpen = false): Promise<ApplicationRow[]> {
  const rows = await sql(tx).unsafe<AppSqlRow[]>(
    `select ${APP_COLUMNS} from vetting.applications where practitioner_id = $1 ${onlyOpen ? "and status in ('in_progress','under_review','information_requested')" : ''} order by created_at desc`,
    [practitionerId],
  );
  return rows.map(mapApp);
}

export async function findActiveApplication(tx: DbTransaction, practitionerId: string, panelId: string, engagementId: string | null): Promise<ApplicationRow | null> {
  const rows = await sql(tx).unsafe<AppSqlRow[]>(
    `select ${APP_COLUMNS} from vetting.applications
      where practitioner_id = $1 and panel_id = $2 and coalesce(engagement_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        and status not in ('withdrawn','decided')`,
    [practitionerId, panelId, engagementId],
  );
  return rows[0] ? mapApp(rows[0]) : null;
}

/** Applications in a given state, oldest first (jobs and rule proposals, system role). */
export async function listApplicationsWhere(tx: DbTransaction, filter: { statuses: readonly ApplicationStatus[]; fieldId?: string; panelId?: string; engagementId?: string; limit: number }): Promise<ApplicationRow[]> {
  const s = sql(tx);
  const rows = await s.unsafe<AppSqlRow[]>(
    `select ${APP_COLUMNS} from vetting.applications
      where status = any($1::text[]) and ($2::uuid is null or field_id = $2) and ($3::uuid is null or panel_id = $3) and ($4::uuid is null or engagement_id = $4)
      order by created_at limit $5`,
    [filter.statuses as string[], filter.fieldId ?? null, filter.panelId ?? null, filter.engagementId ?? null, filter.limit],
  );
  return rows.map(mapApp);
}

export async function insertApplication(
  writer: DbTransaction,
  a: { practitionerId: string; targetType: 'engagement' | 'panel'; engagementId: string | null; panelId: string; fieldId: string; source: ApplicationSource; blockedReason: BlockedReason | null },
): Promise<{ id: string; ref: string }> {
  const rows = await sql(writer)<{ id: string; ref: string }[]>`
    insert into vetting.applications (practitioner_id, target_type, engagement_id, panel_id, field_id, source, blocked_reason)
    values (${a.practitionerId}, ${a.targetType}, ${a.engagementId}, ${a.panelId}, ${a.fieldId}, ${a.source}, ${a.blockedReason})
    returning id, ref`;
  const r = rows[0];
  if (!r) throw new Error('applications insert returned no row');
  return r;
}

export interface ApplicationPatch {
  status?: ApplicationStatus;
  blockedReason?: BlockedReason | null;
  checklistVersion?: number;
  completedAt?: Instant | null;
  slaClockId?: string | null;
  decisionDueOn?: string | null;
  isOverdue?: boolean;
  assignedTo?: string | null;
  currentDecisionId?: string | null;
  withdrawnAt?: Instant | null;
  engagementId?: string | null;
  targetType?: 'engagement' | 'panel';
}

const PATCH_COLUMNS: Record<keyof ApplicationPatch, string> = {
  status: 'status', blockedReason: 'blocked_reason', checklistVersion: 'checklist_version', completedAt: 'completed_at', slaClockId: 'sla_clock_id',
  decisionDueOn: 'decision_due_on', isOverdue: 'is_overdue', assignedTo: 'assigned_to', currentDecisionId: 'current_decision_id',
  withdrawnAt: 'withdrawn_at', engagementId: 'engagement_id', targetType: 'target_type',
};

/** Optimistic update: returns false when `lock_version` moved (00 §8.5). */
export async function updateApplication(writer: DbTransaction, applicationId: string, patch: ApplicationPatch, expectedLockVersion?: number): Promise<boolean> {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof ApplicationPatch, unknown][];
  if (entries.length === 0) return true;
  const sets = entries.map(([k], i) => `${PATCH_COLUMNS[k]} = $${i + 2}`);
  const params: unknown[] = [applicationId, ...entries.map(([, v]) => v)];
  let where = 'id = $1';
  if (expectedLockVersion !== undefined) {
    params.push(expectedLockVersion);
    where += ` and lock_version = $${params.length}`;
  }
  const rows = await sql(writer).unsafe<{ id: string }[]>(`update vetting.applications set ${sets.join(', ')} where ${where} returning id`, params as never[]);
  return rows.length === 1;
}

// ---- application_steps -----------------------------------------------------------------------------------------

export interface StepRow {
  readonly id: string;
  readonly applicationId: string;
  readonly kind: StepKind;
  readonly position: number;
  readonly groupKey: StepGroup;
  readonly requirement: StepRequirement;
  readonly status: StepStatus;
  readonly lockReason: string | null;
  readonly isPaid: boolean;
  readonly payRateMinor: bigint | null;
  readonly payRateCurrency: string | null;
  readonly payRateUnit: 'hour' | null;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  readonly reusedDoneAt: Instant | null;
  readonly reusedFromApplicationId: string | null;
  readonly doneAt: Instant | null;
  readonly waitingDetailKey: string | null;
  readonly c1ThresholdSeconds: number;
}

export async function listSteps(tx: DbTransaction, applicationIds: readonly string[]): Promise<StepRow[]> {
  if (applicationIds.length === 0) return [];
  const s = sql(tx);
  const rows = await s<{
    id: string; application_id: string; kind: StepKind; position: number; group_key: StepGroup; requirement: StepRequirement; status: StepStatus; lock_reason: string | null;
    is_paid: boolean; pay_rate_minor: bigint | null; pay_rate_currency: string | null; pay_rate_unit: 'hour' | null; estimate_min_seconds: number; estimate_max_seconds: number;
    subject_type: string | null; subject_id: string | null; reused_done_at: Date | null; reused_from_application_id: string | null; done_at: Date | null; waiting_detail_key: string | null; c1_threshold_seconds: number;
  }[]>`
    select id, application_id, kind, position, group_key, requirement, status, lock_reason, is_paid, pay_rate_minor, pay_rate_currency, pay_rate_unit,
           estimate_min_seconds, estimate_max_seconds, subject_type, subject_id, reused_done_at, reused_from_application_id, done_at, waiting_detail_key, c1_threshold_seconds
      from vetting.application_steps where application_id = any(${s.array(applicationIds as string[])}::uuid[])
     order by application_id, case group_key when 'profile' then 0 when 'verification' then 1 when 'qualification' then 2 else 3 end, position`;
  return rows.map((r) => ({
    id: r.id, applicationId: r.application_id, kind: r.kind, position: r.position, groupKey: r.group_key, requirement: r.requirement, status: r.status,
    lockReason: r.lock_reason, isPaid: r.is_paid, payRateMinor: r.pay_rate_minor, payRateCurrency: r.pay_rate_currency, payRateUnit: r.pay_rate_unit,
    estimateMinSeconds: r.estimate_min_seconds, estimateMaxSeconds: r.estimate_max_seconds, subjectType: r.subject_type, subjectId: r.subject_id,
    reusedDoneAt: at(r.reused_done_at), reusedFromApplicationId: r.reused_from_application_id, doneAt: at(r.done_at), waitingDetailKey: r.waiting_detail_key,
    c1ThresholdSeconds: r.c1_threshold_seconds,
  }));
}

function stepValues(applicationId: string, p: PlannedStep) {
  return {
    application_id: applicationId,
    kind: p.kind,
    position: p.position,
    group_key: p.groupKey,
    requirement: p.requirement,
    status: p.status,
    lock_reason: p.lockReasonKey,
    is_paid: p.isPaid,
    pay_rate_minor: p.payRate ? p.payRate.minor.toString() : null,
    pay_rate_currency: p.payRate?.currency ?? null,
    pay_rate_unit: p.payRate ? 'hour' : null,
    estimate_min_seconds: p.estimateMinSeconds,
    estimate_max_seconds: p.estimateMaxSeconds,
    subject_type: p.subjectType,
    subject_id: p.subjectId,
    reused_done_at: p.reusedDoneAt,
    reused_from_application_id: p.reusedFromApplicationId,
    done_at: p.doneAt,
    waiting_detail_key: p.waitingDetailKey,
    c1_threshold_seconds: p.c1ThresholdSeconds,
  };
}

export async function insertSteps(writer: DbTransaction, applicationId: string, steps: readonly PlannedStep[]): Promise<void> {
  if (steps.length === 0) return;
  const s = sql(writer);
  await s`insert into vetting.application_steps ${s(steps.map((p) => stepValues(applicationId, p)) as never)}`;
}

export async function updateStep(writer: DbTransaction, stepId: string, p: PlannedStep): Promise<void> {
  await sql(writer)`
    update vetting.application_steps set status = ${p.status}, requirement = ${p.requirement}, lock_reason = ${p.lockReasonKey},
      is_paid = ${p.isPaid}, pay_rate_minor = ${p.payRate ? p.payRate.minor.toString() : null}, pay_rate_currency = ${p.payRate?.currency ?? null},
      pay_rate_unit = ${p.payRate ? 'hour' : null}, estimate_min_seconds = ${p.estimateMinSeconds}, estimate_max_seconds = ${p.estimateMaxSeconds},
      done_at = ${p.doneAt}, reused_done_at = ${p.reusedDoneAt}, reused_from_application_id = ${p.reusedFromApplicationId},
      waiting_detail_key = ${p.waitingDetailKey}, c1_threshold_seconds = ${p.c1ThresholdSeconds}
     where id = ${stepId}`;
}

export async function markStepsNotRequired(writer: DbTransaction, stepIds: readonly string[]): Promise<void> {
  if (stepIds.length === 0) return;
  const s = sql(writer);
  await s`update vetting.application_steps set status = 'not_required' where id = any(${s.array(stepIds as string[])}::uuid[])`;
}

// ---- application_events (append-only timeline) -----------------------------------------------------------------

export type ApplicationEventKind =
  | 'applied' | 'step_done' | 'step_needs_attention' | 'completed' | 'information_requested' | 'information_provided' | 'decision_issued'
  | 'decision_revised' | 'withdrawn' | 'message_sent' | 'decision_date_moved' | 'retargeted' | 'checklist_reopened' | 'panel_admitted' | 'panel_waitlisted';

export async function appendEvent(writer: DbTransaction, e: { applicationId: string; kind: ApplicationEventKind; stepKind?: StepKind | null; occurredAt: Instant; facts?: ApplicationEventFacts; messageId?: string | null }): Promise<void> {
  const s = sql(writer);
  await s`insert into vetting.application_events (application_id, kind, step_kind, occurred_at, message_id, facts, recorded_by)
          values (${e.applicationId}, ${e.kind}, ${e.stepKind ?? null}, ${e.occurredAt}, ${e.messageId ?? null}, ${s.json((e.facts ?? {}) as never)}, app.uid())`;
}

export interface TimelineRow {
  readonly kind: ApplicationEventKind;
  readonly stepKind: StepKind | null;
  readonly occurredAt: Instant;
  readonly facts: ApplicationEventFacts;
}

export async function listEvents(tx: DbTransaction, applicationId: string): Promise<TimelineRow[]> {
  const rows = await sql(tx)<{ kind: ApplicationEventKind; step_kind: StepKind | null; occurred_at: Date; facts: ApplicationEventFacts }[]>`
    select kind, step_kind, occurred_at, facts from vetting.application_events where application_id = ${applicationId} order by occurred_at, id`;
  return rows.map((r) => ({ kind: r.kind, stepKind: r.step_kind, occurredAt: at(r.occurred_at) as Instant, facts: r.facts }));
}
