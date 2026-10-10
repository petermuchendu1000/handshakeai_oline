/**
 * Configuration parameters, feature flags, schedules and the two-person change proposals that guard them
 * (26 §2.2, §3.12, §3.13, §4.8). Every write appends a version: `config_parameter_versions` and
 * `feature_flag_versions` are append-only, so a past decision stays re-explainable (00 §12.3).
 */
import { fail, ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { at, atReq, guarded, num, sql, uuidOf } from './db';

export type TargetKind = 'config_parameter' | 'feature_flag' | 'schedule';
export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'expired';

export interface ConfigParameter {
  parameterId: string;
  key: string;
  ownerModule: string;
  valueType: string;
  unit: string | null;
  description: string;
  isPublic: boolean;
  isConsequential: boolean;
  requiresTwoPerson: boolean;
  constraints: unknown;
  currentVersionNo: number | null;
  currentValue: unknown;
  effectiveFrom: Instant | null;
}

interface ParamRaw {
  id: string;
  key: string;
  owner_module: string;
  value_type: string;
  unit: string | null;
  description: string;
  is_public: boolean;
  is_consequential: boolean;
  requires_two_person: boolean;
  constraints: unknown;
  version_no: number | null;
  value: unknown;
  effective_from: Date | null;
}

const PARAM_SELECT = `
  select p.id, p.key, p.owner_module, p.value_type, p.unit, p.description, p.is_public, p.is_consequential,
         p.requires_two_person, p.constraints, v.version_no, v.value, v.effective_from
    from platform.config_parameters p
    left join lateral (
      select version_no, value, effective_from from platform.config_parameter_versions
       where parameter_id = p.id order by version_no desc limit 1) v on true`;

function toParameter(r: ParamRaw): ConfigParameter {
  return {
    parameterId: r.id,
    key: r.key,
    ownerModule: r.owner_module,
    valueType: r.value_type,
    unit: r.unit,
    description: r.description,
    isPublic: r.is_public,
    isConsequential: r.is_consequential,
    requiresTwoPerson: r.requires_two_person,
    constraints: r.constraints,
    currentVersionNo: r.version_no,
    currentValue: r.value,
    effectiveFrom: at(r.effective_from),
  };
}

export async function parameterByKey(tx: DbTransaction, key: string): Promise<ConfigParameter | null> {
  const rows = await sql(tx).unsafe<ParamRaw[]>(`${PARAM_SELECT} where p.key = $1`, [key]);
  const row = rows[0];
  return row ? toParameter(row) : null;
}

export async function listParameters(tx: DbTransaction, ownerModule: string | null): Promise<ConfigParameter[]> {
  const rows = ownerModule === null
    ? await sql(tx).unsafe<ParamRaw[]>(`${PARAM_SELECT} order by p.key`)
    : await sql(tx).unsafe<ParamRaw[]>(`${PARAM_SELECT} where p.owner_module = $1 order by p.key`, [ownerModule]);
  return rows.map(toParameter);
}

/** `getParameter(key, at)` over the kernel read helper; the version effective at `at` (26 §4.8 item 3). */
export async function parameterAt(tx: DbTransaction, key: string, atInstant: Instant): Promise<{ value: unknown; valueType: string; versionNo: number; effectiveFrom: Instant } | null> {
  const rows = await sql(tx)<{ value: unknown; value_type: string; version_no: number; effective_from: Date }[]>`
    select value, value_type, version_no, effective_from from platform.get_parameter(${key}, ${atInstant}::timestamptz)`;
  const row = rows[0];
  return row ? { value: row.value, valueType: row.value_type, versionNo: row.version_no, effectiveFrom: atReq(row.effective_from) } : null;
}

/** Appends a parameter version. `effectiveFrom` may be in the future (26 §4.8 item 3). */
export async function appendParameterVersion(
  writer: DbTransaction,
  input: { parameterId: string; value: unknown; effectiveFrom: Instant; reason: string; setByUserId: string | null; secondApproverUserId: string | null; decisionRecordId: string | null; baseVersionNo: number | null },
): Promise<Result<{ versionNo: number }>> {
  const s0 = sql(writer);
  return guarded(writer, async (s) => {
    const current = await s<{ version_no: number }[]>`
      select coalesce(max(version_no), 0) as version_no from platform.config_parameter_versions where parameter_id = ${input.parameterId}`;
    const currentNo = num(current[0]?.version_no);
    if (input.baseVersionNo !== null && currentNo !== input.baseVersionNo) {
      throw Object.assign(new Error('CONFLICT: parameter version moved'), { code: '40001' });
    }
    const rows = await s<{ version_no: number }[]>`
      insert into platform.config_parameter_versions
        (parameter_id, version_no, value, effective_from, reason, set_by_user_id, second_approver_user_id, decision_record_id)
      values (${input.parameterId}, ${currentNo + 1}, ${s0.json(input.value as never)}, ${input.effectiveFrom}::timestamptz,
              ${input.reason}, ${uuidOf(input.setByUserId)}::uuid, ${uuidOf(input.secondApproverUserId)}::uuid, ${uuidOf(input.decisionRecordId)}::uuid)
      returning version_no`;
    const versionNo = num(rows[0]?.version_no, currentNo + 1);
    await s`update platform.config_parameters set current_version_no = ${versionNo} where id = ${input.parameterId}`;
    return { versionNo };
  });
}

export interface FeatureFlagRow {
  flagId: string;
  key: string;
  kind: 'release' | 'kill_switch' | 'experiment' | 'ops';
  ownerModule: string;
  description: string;
  currentVersionNo: number;
  archivedAt: Instant | null;
  rules: unknown;
}

export async function flagByKey(tx: DbTransaction, key: string): Promise<FeatureFlagRow | null> {
  const rows = await sql(tx)<{ id: string; key: string; kind: FeatureFlagRow['kind']; owner_module: string; description: string; current_version_no: number; archived_at: Date | null; rules: unknown }[]>`
    select f.id, f.key, f.kind, f.owner_module, f.description, f.current_version_no, f.archived_at,
           (select rules from platform.feature_flag_versions v where v.flag_id = f.id order by v.version_no desc limit 1) as rules
      from platform.feature_flags f where f.key = ${key}`;
  const row = rows[0];
  return row
    ? { flagId: row.id, key: row.key, kind: row.kind, ownerModule: row.owner_module, description: row.description, currentVersionNo: row.current_version_no, archivedAt: at(row.archived_at), rules: row.rules }
    : null;
}

export async function appendFlagVersion(
  writer: DbTransaction,
  input: { flagId: string; rules: unknown; reason: string; setByUserId: string | null; baseVersionNo: number | null },
): Promise<Result<{ versionNo: number }>> {
  const s0 = sql(writer);
  return guarded(writer, async (s) => {
    const current = await s<{ current_version_no: number }[]>`select current_version_no from platform.feature_flags where id = ${input.flagId}`;
    const currentNo = num(current[0]?.current_version_no);
    if (input.baseVersionNo !== null && currentNo !== input.baseVersionNo) {
      throw Object.assign(new Error('CONFLICT: flag version moved'), { code: '40001' });
    }
    const rows = await s<{ version_no: number }[]>`
      insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id)
      values (${input.flagId}, ${currentNo + 1}, ${s0.json(input.rules as never)}, ${input.reason}, ${uuidOf(input.setByUserId)}::uuid)
      returning version_no`;
    const versionNo = num(rows[0]?.version_no, currentNo + 1);
    await s`update platform.feature_flags set current_version_no = ${versionNo} where id = ${input.flagId}`;
    return { versionNo };
  });
}

export async function archiveFlag(writer: DbTransaction, key: string): Promise<Result<void>> {
  const r = await guarded(writer, (s) => s`update platform.feature_flags set archived_at = now() where key = ${key} and archived_at is null`);
  if (!r.ok) return r;
  return ok(undefined);
}

export interface ScheduleRow {
  jobName: string;
  cronExpression: string | null;
  isEnabled: boolean;
  environmentScope: string;
  isCommitmentCritical: boolean;
  graceSeconds: number;
  heartbeatRef: string | null;
  lockVersion: number;
}

export async function scheduleByName(tx: DbTransaction, jobName: string): Promise<ScheduleRow | null> {
  const rows = await sql(tx)<{ job_name: string; cron_expression: string | null; is_enabled: boolean; environment_scope: string; is_commitment_critical: boolean; grace_seconds: number; heartbeat_ref: string | null; lock_version: number }[]>`
    select job_name, cron_expression, is_enabled, environment_scope, is_commitment_critical, grace_seconds, heartbeat_ref, lock_version
      from platform.schedules where job_name = ${jobName}`;
  const row = rows[0];
  return row
    ? { jobName: row.job_name, cronExpression: row.cron_expression, isEnabled: row.is_enabled, environmentScope: row.environment_scope, isCommitmentCritical: row.is_commitment_critical, graceSeconds: row.grace_seconds, heartbeatRef: row.heartbeat_ref, lockVersion: row.lock_version }
    : null;
}

export async function listSchedules(tx: DbTransaction): Promise<(ScheduleRow & { lastRunAt: Instant | null; lastRunStatus: string | null })[]> {
  const rows = await sql(tx)<{ job_name: string; cron_expression: string | null; is_enabled: boolean; environment_scope: string; is_commitment_critical: boolean; grace_seconds: number; heartbeat_ref: string | null; lock_version: number; last_run_at: Date | null; last_run_status: string | null }[]>`
    select s.job_name, s.cron_expression, s.is_enabled, s.environment_scope, s.is_commitment_critical,
           s.grace_seconds, s.heartbeat_ref, s.lock_version, r.started_at as last_run_at, r.status as last_run_status
      from platform.schedules s
      left join lateral (
        select started_at, status from platform.job_runs j where j.job_name = s.job_name
         order by j.started_at desc limit 1) r on true
     order by s.job_name`;
  return rows.map((row) => ({
    jobName: row.job_name,
    cronExpression: row.cron_expression,
    isEnabled: row.is_enabled,
    environmentScope: row.environment_scope,
    isCommitmentCritical: row.is_commitment_critical,
    graceSeconds: row.grace_seconds,
    heartbeatRef: row.heartbeat_ref,
    lockVersion: row.lock_version,
    lastRunAt: at(row.last_run_at),
    lastRunStatus: row.last_run_status,
  }));
}

export async function setScheduleEnabled(writer: DbTransaction, input: { jobName: string; isEnabled: boolean; lockVersion: number }): Promise<Result<void>> {
  const r = await guarded(writer, async (s) => {
    const rows = await s<{ job_name: string }[]>`
      update platform.schedules set is_enabled = ${input.isEnabled}
       where job_name = ${input.jobName} and lock_version = ${input.lockVersion}
      returning job_name`;
    if (rows.length === 0) throw Object.assign(new Error('CONFLICT: schedule moved'), { code: '40001' });
    return undefined;
  });
  if (!r.ok) return r;
  return ok(undefined);
}

export interface ProposalRow {
  proposalId: string;
  targetKind: TargetKind;
  targetKey: string;
  proposedChange: unknown;
  baseVersionNo: number | null;
  status: ProposalStatus;
  reason: string;
  proposedByUserId: string | null;
  approvedByUserId: string | null;
  expiresAt: Instant | null;
  recordedAt: Instant;
}

interface ProposalRaw {
  id: string;
  target_kind: TargetKind;
  target_key: string;
  proposed_change: unknown;
  base_version_no: number | null;
  status: ProposalStatus;
  reason: string;
  proposed_by_user_id: string | null;
  approved_by_user_id: string | null;
  expires_at: Date | null;
  created_at: Date;
}

function toProposal(r: ProposalRaw): ProposalRow {
  return {
    proposalId: r.id,
    targetKind: r.target_kind,
    targetKey: r.target_key,
    proposedChange: r.proposed_change,
    baseVersionNo: r.base_version_no,
    status: r.status,
    reason: r.reason,
    proposedByUserId: r.proposed_by_user_id,
    approvedByUserId: r.approved_by_user_id,
    expiresAt: at(r.expires_at),
    recordedAt: atReq(r.created_at),
  };
}

export async function proposalById(tx: DbTransaction, proposalId: string): Promise<ProposalRow | null> {
  const rows = await sql(tx)<ProposalRaw[]>`select * from platform.change_proposals where id = ${proposalId}`;
  const row = rows[0];
  return row ? toProposal(row) : null;
}

export async function pendingProposalFor(tx: DbTransaction, targetKind: TargetKind, targetKey: string): Promise<ProposalRow | null> {
  const rows = await sql(tx)<ProposalRaw[]>`
    select * from platform.change_proposals
     where target_kind = ${targetKind} and target_key = ${targetKey} and status = 'pending' limit 1`;
  const row = rows[0];
  return row ? toProposal(row) : null;
}

export async function listProposals(tx: DbTransaction, status: ProposalStatus | null): Promise<ProposalRow[]> {
  const rows = status === null
    ? await sql(tx)<ProposalRaw[]>`select * from platform.change_proposals order by created_at desc limit 200`
    : await sql(tx)<ProposalRaw[]>`select * from platform.change_proposals where status = ${status} order by created_at desc limit 200`;
  return rows.map(toProposal);
}

export async function insertProposal(
  writer: DbTransaction,
  input: { targetKind: TargetKind; targetKey: string; proposedChange: unknown; baseVersionNo: number | null; reason: string; proposedByUserId: string; expiresAt: Instant },
): Promise<Result<{ proposalId: string }>> {
  const s0 = sql(writer);
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.change_proposals
      (target_kind, target_key, proposed_change, base_version_no, status, reason, proposed_by_user_id,
       proposed_at, expires_at)
    values (${input.targetKind}, ${input.targetKey}, ${s0.json(input.proposedChange as never)}, ${input.baseVersionNo},
            'pending', ${input.reason}, ${uuidOf(input.proposedByUserId)}::uuid, now(), ${input.expiresAt}::timestamptz)
    returning id`);
  if (!r.ok) return r;
  const id = r.value[0]?.id;
  if (id === undefined) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
  return ok({ proposalId: id });
}

export async function closeProposal(
  writer: DbTransaction,
  input: { proposalId: string; status: Exclude<ProposalStatus, 'pending'>; approvedByUserId: string | null; decisionRecordId: string | null; reason: string | null },
): Promise<Result<void>> {
  const r = await guarded(writer, async (s) => {
    const rows = await s<{ id: string }[]>`
      update platform.change_proposals
         set status = ${input.status},
             approved_by_user_id = ${uuidOf(input.approvedByUserId)}::uuid,
             decided_at = now(),
             decision_record_id = ${uuidOf(input.decisionRecordId)}::uuid,
             rejection_reason = coalesce(${input.reason}, rejection_reason)
       where id = ${input.proposalId} and status = 'pending'
      returning id`;
    if (rows.length === 0) throw Object.assign(new Error('CONFLICT: proposal already decided'), { code: '40001' });
    return undefined;
  });
  if (!r.ok) return r;
  return ok(undefined);
}

/** `platform.expire_change_proposals`: pending proposals past `expires_at` become `expired` (26 §7). */
export async function expireProposals(writer: DbTransaction): Promise<number> {
  const rows = await sql(writer)<{ id: string }[]>`
    update platform.change_proposals set status = 'expired', decided_at = now()
     where status = 'pending' and expires_at is not null and expires_at < now()
    returning id`;
  return rows.length;
}
