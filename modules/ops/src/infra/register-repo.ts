/** SQL for the Commitment Register (25 §2.2.20–§2.2.27). */
import type { DbTransaction } from '@pantheons/kernel';
import type { Claimability } from '../domain/state-machines';
import { at, atReq, guarded, sql } from './db';

export interface CommitmentRow {
  readonly id: string;
  readonly code: string;
  readonly nameKey: string;
  readonly phase: string;
  readonly ownerStaffId: string | null;
  readonly ownerFunction: string;
  readonly claimability: Claimability;
  readonly currentVersionId: string | null;
  readonly requiresTwoPerson: boolean;
  readonly fallbackCopyKey: string;
  readonly lastBreachAt: string | null;
  readonly updatedAt: string;
}

type CommitmentSql = { id: string; code: string; name_key: string; phase: string; owner_staff_id: string | null; owner_function: string; claimability: Claimability; current_version_id: string | null; requires_two_person_controls: boolean; fallback_copy_key: string; last_breach_at: Date | null; updated_at: Date };
const COMMITMENT_COLS = `id, code, name_key, phase, owner_staff_id, owner_function, claimability, current_version_id, requires_two_person_controls, fallback_copy_key, last_breach_at, updated_at`;
const toCommitment = (r: CommitmentSql): CommitmentRow => ({ id: r.id, code: r.code, nameKey: r.name_key, phase: r.phase, ownerStaffId: r.owner_staff_id, ownerFunction: r.owner_function, claimability: r.claimability, currentVersionId: r.current_version_id, requiresTwoPerson: r.requires_two_person_controls, fallbackCopyKey: r.fallback_copy_key, lastBreachAt: at(r.last_breach_at), updatedAt: atReq(r.updated_at) });

export async function listCommitments(tx: DbTransaction): Promise<CommitmentRow[]> {
  const rows = await sql(tx).unsafe<CommitmentSql[]>(`select ${COMMITMENT_COLS} from ops.commitments order by (substr(code, 2))::int`);
  return rows.map(toCommitment);
}

export async function findCommitment(tx: DbTransaction, by: { id?: string; code?: string }): Promise<CommitmentRow | null> {
  const rows = by.id
    ? await sql(tx).unsafe<CommitmentSql[]>(`select ${COMMITMENT_COLS} from ops.commitments where id = $1`, [by.id])
    : await sql(tx).unsafe<CommitmentSql[]>(`select ${COMMITMENT_COLS} from ops.commitments where code = $1`, [by.code ?? '']);
  return rows[0] ? toCommitment(rows[0]) : null;
}

export async function insertCommitment(writer: DbTransaction, c: { code: string; nameKey: string; phase: string; ownerFunction: string; fallbackCopyKey: string; requiresTwoPerson: boolean }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.commitments (code, name_key, phase, owner_function, claimability, requires_two_person_controls, fallback_copy_key)
    values (${c.code}, ${c.nameKey}, ${c.phase}, ${c.ownerFunction}, 'not_claimable', ${c.requiresTwoPerson}, ${c.fallbackCopyKey})
    on conflict (code) do nothing returning id`);
}

export async function updateCommitment(writer: DbTransaction, id: string, set: Record<string, unknown>, expectedClaimability?: Claimability) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const params: unknown[] = [id, ...cols.map((k) => set[k])];
  let where = 'id = $1';
  if (expectedClaimability) {
    params.push(expectedClaimability);
    where += ` and claimability = $${params.length}`;
  }
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.commitments set ${assignments} where ${where} returning id`, params as never[]));
}

export interface VersionRow {
  readonly id: string;
  readonly commitmentId: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'in_signoff' | 'effective' | 'superseded';
  readonly policySha256: string;
  readonly metricKeys: string[];
  readonly parameterKeys: string[];
  readonly enforcingPages: string[];
  readonly effectiveAt: string | null;
}

type VersionSql = { id: string; commitment_id: string; version_no: number; status: VersionRow['status']; policy_sha256: string; metric_keys: string[]; parameter_keys: string[]; enforcing_pages: string[]; effective_at: Date | null };
const toVersion = (r: VersionSql): VersionRow => ({ id: r.id, commitmentId: r.commitment_id, versionNo: r.version_no, status: r.status, policySha256: r.policy_sha256, metricKeys: r.metric_keys, parameterKeys: r.parameter_keys, enforcingPages: r.enforcing_pages, effectiveAt: at(r.effective_at) });

export async function versionsOf(tx: DbTransaction, commitmentId: string): Promise<VersionRow[]> {
  const rows = await sql(tx)<VersionSql[]>`select id, commitment_id, version_no, status, policy_sha256, metric_keys, parameter_keys, enforcing_pages, effective_at from ops.commitment_versions where commitment_id = ${commitmentId} order by version_no desc`;
  return rows.map(toVersion);
}

export async function findVersion(tx: DbTransaction, id: string): Promise<VersionRow | null> {
  const rows = await sql(tx)<VersionSql[]>`select id, commitment_id, version_no, status, policy_sha256, metric_keys, parameter_keys, enforcing_pages, effective_at from ops.commitment_versions where id = ${id}`;
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function insertVersion(writer: DbTransaction, v: { commitmentId: string; operationalDefinitionKey: string; policyDocumentVersionId: string | null; policySha256: string; metricKeys: readonly string[]; parameterKeys: readonly string[]; enforcingPages: readonly string[] }) {
  return guarded(writer, (s) => s<{ id: string; version_no: number }[]>`
    insert into ops.commitment_versions (commitment_id, version_no, status, operational_definition_key, policy_document_version_id, policy_sha256, metric_keys, parameter_keys, enforcing_pages)
    select ${v.commitmentId}::uuid, coalesce(max(version_no), 0) + 1, 'draft', ${v.operationalDefinitionKey}, ${v.policyDocumentVersionId}::uuid, ${v.policySha256},
           ${v.metricKeys as string[]}::text[], ${v.parameterKeys as string[]}::text[], ${v.enforcingPages as string[]}::text[]
      from ops.commitment_versions where commitment_id = ${v.commitmentId}::uuid
    returning id, version_no`);
}

export async function updateVersion(writer: DbTransaction, id: string, expected: VersionRow['status'], set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => (Array.isArray(set[k]) ? `${k} = $${i + 3}::text[]` : `${k} = $${i + 3}`)).join(', ');
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.commitment_versions set ${assignments} where id = $1 and status = $2 returning id`, [id, expected, ...cols.map((k) => set[k])] as never[]));
}

export interface ParameterRow {
  readonly id: string;
  readonly paramKey: string;
  readonly commitmentId: string;
  readonly versionNo: number;
  readonly value: unknown;
  readonly valueType: string;
  readonly unitKey: string | null;
  readonly allowedValues: unknown;
  readonly isWeakening: boolean;
  readonly effectiveFrom: string;
  readonly status: 'proposed' | 'approved' | 'rejected' | 'withdrawn';
  readonly proposedBy: string;
  readonly proposedAt: string;
  readonly approvedAt: string | null;
  readonly decisionRef: string | null;
}

type ParamSql = { id: string; param_key: string; commitment_id: string; version_no: number; value: unknown; value_type: string; unit_key: string | null; allowed_values: unknown; is_weakening: boolean; effective_from: Date; status: ParameterRow['status']; proposed_by: string; proposed_at: Date; approved_at: Date | null; decision_ref: string | null };
const PARAM_COLS = `id, param_key, commitment_id, version_no, value, value_type, unit_key, allowed_values, is_weakening, effective_from, status, proposed_by, proposed_at, approved_at, decision_ref`;
const toParam = (r: ParamSql): ParameterRow => ({ id: r.id, paramKey: r.param_key, commitmentId: r.commitment_id, versionNo: r.version_no, value: r.value, valueType: r.value_type, unitKey: r.unit_key, allowedValues: r.allowed_values, isWeakening: r.is_weakening, effectiveFrom: atReq(r.effective_from), status: r.status, proposedBy: r.proposed_by, proposedAt: atReq(r.proposed_at), approvedAt: at(r.approved_at), decisionRef: r.decision_ref });

export async function parametersOf(tx: DbTransaction, commitmentId: string): Promise<ParameterRow[]> {
  const rows = await sql(tx).unsafe<ParamSql[]>(`select ${PARAM_COLS} from ops.commitment_parameters where commitment_id = $1 order by param_key, version_no desc`, [commitmentId]);
  return rows.map(toParam);
}

export async function findParameter(tx: DbTransaction, id: string): Promise<ParameterRow | null> {
  const rows = await sql(tx).unsafe<ParamSql[]>(`select ${PARAM_COLS} from ops.commitment_parameters where id = $1`, [id]);
  return rows[0] ? toParam(rows[0]) : null;
}

export async function latestApproved(tx: DbTransaction, key: string): Promise<ParameterRow | null> {
  const rows = await sql(tx).unsafe<ParamSql[]>(`select ${PARAM_COLS} from ops.commitment_parameters where param_key = $1 and status = 'approved' order by version_no desc limit 1`, [key]);
  return rows[0] ? toParam(rows[0]) : null;
}

/** The approved version in effect at an instant (getParameter). */
export async function effectiveVersionNo(tx: DbTransaction, key: string, atInstant: string): Promise<number | null> {
  const rows = await sql(tx)<{ version_no: number }[]>`
    select version_no from ops.commitment_parameters where param_key = ${key} and status = 'approved' and effective_from <= ${atInstant}::timestamptz
     order by effective_from desc, version_no desc limit 1`;
  return rows[0]?.version_no ?? null;
}

export async function insertParameter(writer: DbTransaction, p: { key: string; commitmentId: string; value: unknown; valueType: string; unitKey: string | null; allowedValues: unknown; isWeakening: boolean; effectiveFrom: string; rationaleSha: string; proposedBy: string; decisionRef: string | null }) {
  return guarded(writer, (s) => s<{ id: string; version_no: number }[]>`
    insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, unit_key, allowed_values, is_weakening, effective_from, status, rationale_sha256, proposed_by, decision_ref)
    select ${p.key}, ${p.commitmentId}::uuid, coalesce(max(version_no), 0) + 1, ${s.json(p.value as never)}, ${p.valueType}, ${p.unitKey},
           ${p.allowedValues === null || p.allowedValues === undefined ? null : s.json(p.allowedValues as never)}, ${p.isWeakening}, ${p.effectiveFrom}::timestamptz, 'proposed', ${p.rationaleSha}, ${p.proposedBy}::uuid, ${p.decisionRef}
      from ops.commitment_parameters where param_key = ${p.key}
    returning id, version_no`);
}

export async function decideParameter(writer: DbTransaction, id: string, to: 'approved' | 'rejected' | 'withdrawn', set: { approvedBy?: string; approvedAt?: string; drId?: string }) {
  return guarded(writer, (s) =>
    to === 'approved'
      ? s<{ id: string }[]>`update ops.commitment_parameters set status = 'approved', approved_by = ${set.approvedBy ?? null}::uuid, approved_at = ${set.approvedAt ?? null}::timestamptz, dr_id = ${set.drId ?? null}::uuid where id = ${id}::uuid and status = 'proposed' returning id`
      : s<{ id: string }[]>`update ops.commitment_parameters set status = ${to} where id = ${id}::uuid and status = 'proposed' returning id`,
  );
}

export interface ControlRow {
  readonly id: string;
  readonly commitmentId: string;
  readonly commitmentCode: string;
  readonly controlKey: string;
  readonly testName: string;
  readonly enforcingModule: string;
  readonly commandName: string | null;
  readonly probeKind: 'ci_only' | 'prod_probe' | 'both';
  readonly twoPersonRuleKey: string | null;
  readonly isRequiredForClaim: boolean;
  readonly status: 'active' | 'retired';
}

type ControlSql = { id: string; commitment_id: string; code: string; control_key: string; test_name: string; enforcing_module: string; command_name: string | null; probe_kind: ControlRow['probeKind']; two_person_rule_key: string | null; is_required_for_claim: boolean; status: ControlRow['status'] };
const toControl = (r: ControlSql): ControlRow => ({ id: r.id, commitmentId: r.commitment_id, commitmentCode: r.code, controlKey: r.control_key, testName: r.test_name, enforcingModule: r.enforcing_module, commandName: r.command_name, probeKind: r.probe_kind, twoPersonRuleKey: r.two_person_rule_key, isRequiredForClaim: r.is_required_for_claim, status: r.status });

export async function controls(tx: DbTransaction, filter: { commitmentId?: string; activeOnly?: boolean } = {}): Promise<ControlRow[]> {
  const rows = await sql(tx)<ControlSql[]>`
    select e.id, e.commitment_id, c.code, e.control_key, e.test_name, e.enforcing_module, e.command_name, e.probe_kind, e.two_person_rule_key, e.is_required_for_claim, e.status
      from ops.enforcement_controls e join ops.commitments c on c.id = e.commitment_id
     where (${filter.commitmentId ?? null}::uuid is null or e.commitment_id = ${filter.commitmentId ?? null}::uuid)
       and (not ${filter.activeOnly ?? false} or e.status = 'active')
     order by (substr(c.code, 2))::int, e.control_key`;
  return rows.map(toControl);
}

export async function controlByTestName(tx: DbTransaction, testName: string): Promise<ControlRow | null> {
  return (await controls(tx, { activeOnly: false })).find((c) => c.testName === testName) ?? null;
}

export async function insertControl(writer: DbTransaction, c: { commitmentId: string; controlKey: string; descriptionKey: string; enforcingModule: string; commandName: string | null; testName: string; probeKind: string; twoPersonRuleKey: string | null; isRequiredForClaim: boolean }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.enforcement_controls (commitment_id, control_key, description_key, enforcing_module, command_name, test_name, probe_kind, two_person_rule_key, is_required_for_claim, status)
    values (${c.commitmentId}::uuid, ${c.controlKey}, ${c.descriptionKey}, ${c.enforcingModule}, ${c.commandName}, ${c.testName}, ${c.probeKind}, ${c.twoPersonRuleKey}, ${c.isRequiredForClaim}, 'active')
    returning id`);
}

export async function latestResults(tx: DbTransaction, controlIds: readonly string[]): Promise<Map<string, { environment: string; outcome: string; runAt: string; commitSha: string }[]>> {
  const out = new Map<string, { environment: string; outcome: string; runAt: string; commitSha: string }[]>();
  if (controlIds.length === 0) return out;
  const rows = await sql(tx)<{ control_id: string; environment: string; outcome: string; run_at: Date; commit_sha: string }[]>`
    select distinct on (control_id, environment) control_id, environment, outcome, run_at, commit_sha
      from ops.enforcement_test_results where control_id = any (${controlIds as string[]}::uuid[])
     order by control_id, environment, run_at desc, recorded_at desc`;
  for (const r of rows) {
    const list = out.get(r.control_id) ?? [];
    list.push({ environment: r.environment, outcome: r.outcome, runAt: atReq(r.run_at), commitSha: r.commit_sha });
    out.set(r.control_id, list);
  }
  return out;
}

export async function insertResult(writer: DbTransaction, r: { controlId: string; testName: string; environment: string; runKind: string; commitSha: string; outcome: string; runAt: string; jobRunId: string | null; ciRunUrl: string | null }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.enforcement_test_results (control_id, test_name, environment, run_kind, commit_sha, outcome, run_at, job_run_id, ci_run_url)
    select ${r.controlId}::uuid, ${r.testName}, ${r.environment}, ${r.runKind}, ${r.commitSha}, ${r.outcome}, ${r.runAt}::timestamptz, ${r.jobRunId}::uuid, ${r.ciRunUrl}
     where not exists (select 1 from ops.enforcement_test_results x where x.test_name = ${r.testName} and x.environment = ${r.environment} and x.commit_sha = ${r.commitSha} and x.run_at = ${r.runAt}::timestamptz)
    returning id`);
}

export interface SignoffRow {
  readonly id: string;
  readonly versionId: string;
  readonly fn: 'ops' | 'legal' | 'finance';
  readonly action: 'sign' | 'withdraw';
  readonly signerId: string;
  readonly parameterSetSha256: string;
  readonly recordedAt: string;
}

export async function signoffsOf(tx: DbTransaction, commitmentId: string): Promise<SignoffRow[]> {
  const rows = await sql(tx)<{ id: string; commitment_version_id: string; function: SignoffRow['fn']; action: SignoffRow['action']; signer_id: string; parameter_set_sha256: string; recorded_at: Date }[]>`
    select id, commitment_version_id, function, action, signer_id, parameter_set_sha256, recorded_at from ops.commitment_signoffs where commitment_id = ${commitmentId} order by recorded_at`;
  return rows.map((r) => ({ id: r.id, versionId: r.commitment_version_id, fn: r.function, action: r.action, signerId: r.signer_id, parameterSetSha256: r.parameter_set_sha256, recordedAt: atReq(r.recorded_at) }));
}

export async function insertSignoff(writer: DbTransaction, s0: { commitmentId: string; versionId: string; fn: string; action: string; signerId: string; parameterSetSha256: string; drId: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.commitment_signoffs (commitment_id, commitment_version_id, function, action, signer_id, parameter_set_sha256, dr_id)
    values (${s0.commitmentId}::uuid, ${s0.versionId}::uuid, ${s0.fn}, ${s0.action}, ${s0.signerId}::uuid, ${s0.parameterSetSha256}, ${s0.drId}::uuid) returning id`);
}

export async function insertStatusEvent(writer: DbTransaction, e: { commitmentId: string; from: string; to: string; kind: string; causeRef: string | null; drId: string | null }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.commitment_status_events (commitment_id, from_status, to_status, event_kind, cause_ref, dr_id)
    values (${e.commitmentId}::uuid, ${e.from}, ${e.to}, ${e.kind}, ${e.causeRef}, ${e.drId}::uuid) returning id`);
}

export async function statusEvents(tx: DbTransaction, commitmentId: string): Promise<{ fromStatus: string; toStatus: string; eventKind: string; recordedAt: string; causeRef: string | null }[]> {
  const rows = await sql(tx)<{ from_status: string; to_status: string; event_kind: string; recorded_at: Date; cause_ref: string | null }[]>`
    select from_status, to_status, event_kind, recorded_at, cause_ref from ops.commitment_status_events where commitment_id = ${commitmentId} order by recorded_at desc limit 100`;
  return rows.map((r) => ({ fromStatus: r.from_status, toStatus: r.to_status, eventKind: r.event_kind, recordedAt: atReq(r.recorded_at), causeRef: r.cause_ref }));
}

export async function lastRevocationAt(tx: DbTransaction, commitmentId: string): Promise<string | null> {
  const rows = await sql(tx)<{ recorded_at: Date }[]>`select recorded_at from ops.commitment_status_events where commitment_id = ${commitmentId} and to_status = 'revoked' order by recorded_at desc limit 1`;
  return at(rows[0]?.recorded_at ?? null);
}

export async function claimsOf(tx: DbTransaction, commitmentId: string): Promise<{ copyGateKey: string; pageIds: string[]; isLiveVariant: boolean; observedAt: string }[]> {
  const rows = await sql(tx)<{ copy_gate_key: string; page_ids: string[]; is_live_variant: boolean; observed_at: Date }[]>`
    select copy_gate_key, page_ids, is_live_variant, observed_at from ops.commitment_claims where commitment_id = ${commitmentId} order by copy_gate_key`;
  return rows.map((r) => ({ copyGateKey: r.copy_gate_key, pageIds: r.page_ids, isLiveVariant: r.is_live_variant, observedAt: atReq(r.observed_at) }));
}

export async function upsertClaim(writer: DbTransaction, c: { commitmentId: string; copyGateKey: string; pageIds: readonly string[]; isLiveVariant: boolean; observedAt: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.commitment_claims (commitment_id, copy_gate_key, page_ids, is_live_variant, observed_at)
    values (${c.commitmentId}::uuid, ${c.copyGateKey}, ${c.pageIds as string[]}::text[], ${c.isLiveVariant}, ${c.observedAt}::timestamptz)
    on conflict (commitment_id, copy_gate_key) do update set page_ids = excluded.page_ids, is_live_variant = excluded.is_live_variant, observed_at = excluded.observed_at
    returning id`);
}

/** Distinct eligible people for a set of roles (app.eligible_staff_count, 25 §4.9 G7). */
export async function eligibleStaffCount(tx: DbTransaction, roles: readonly string[]): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select app.eligible_staff_count(${roles as string[]}::text[]) as n`;
  return rows[0]?.n ?? 0;
}

export async function sha(tx: DbTransaction, text: string): Promise<string> {
  const rows = await sql(tx)<{ h: string }[]>`select encode(sha256(convert_to(${text}, 'UTF8')), 'hex') as h`;
  return rows[0]?.h as string;
}
