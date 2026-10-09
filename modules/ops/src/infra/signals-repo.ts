/** SQL for the signal-input catalogue, T&S rules and signals (25 §2.2.1–§2.2.3). */
import type { DbTransaction } from '@pantheons/kernel';
import type { C9Class, CatalogueInput } from '../domain/c9';
import { at, atReq, guarded, sql } from './db';

export async function catalogue(tx: DbTransaction): Promise<(CatalogueInput & { descriptionKey: string; sourceModule: string | null; decisionRef: string | null })[]> {
  const rows = await sql(tx)<{ input_key: string; c9_class: C9Class; disclosed_on_m11_version: string | null; is_active: boolean; description_key: string; source_module: string | null; decision_ref: string | null }[]>`
    select input_key, c9_class, disclosed_on_m11_version, is_active, description_key, source_module, decision_ref
      from ops.signal_input_catalogue order by c9_class, input_key`;
  return rows.map((r) => ({ inputKey: r.input_key, c9Class: r.c9_class, disclosedOnM11Version: r.disclosed_on_m11_version, isActive: r.is_active, descriptionKey: r.description_key, sourceModule: r.source_module, decisionRef: r.decision_ref }));
}

export async function updateInputClass(writer: DbTransaction, inputKey: string, c9Class: C9Class, disclosedOnM11Version: string | null, decisionRef: string | null) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    update ops.signal_input_catalogue set c9_class = ${c9Class}, disclosed_on_m11_version = ${disclosedOnM11Version}, decision_ref = coalesce(${decisionRef}, decision_ref)
     where input_key = ${inputKey} returning id`);
}

export async function activeRulesUsing(tx: DbTransaction, inputKey: string): Promise<string[]> {
  const rows = await sql(tx)<{ id: string }[]>`
    select r.id from ops.ts_rules r join ops.ts_rule_inputs i on i.rule_id = r.id where i.input_key = ${inputKey} and r.status = 'active'`;
  return rows.map((r) => r.id);
}

export interface RuleRow {
  readonly id: string;
  readonly ruleKey: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'active' | 'retired';
  readonly signalType: string;
  readonly severityDefault: string;
  readonly detectorKind: string;
  readonly params: Record<string, unknown>;
  readonly evaluationMode: 'event' | 'batch';
  readonly inputs: string[];
}

export async function insertRule(
  writer: DbTransaction,
  r: { ruleKey: string; signalType: string; severityDefault: string; detectorKind: string; descriptionKey: string; params: Record<string, unknown>; paramsSchemaVersion: number; evaluationMode: string; inputs: readonly string[] },
) {
  return guarded(writer, async (s) => {
    const rows = await s<{ id: string; version_no: number }[]>`
      insert into ops.ts_rules (rule_key, version_no, status, signal_type, severity_default, detector_kind, description_key, params, params_schema_version, evaluation_mode)
      select ${r.ruleKey}, coalesce(max(version_no), 0) + 1, 'draft', ${r.signalType}, ${r.severityDefault}, ${r.detectorKind}, ${r.descriptionKey},
             ${s.json(r.params as never)}, ${r.paramsSchemaVersion}, ${r.evaluationMode}
        from ops.ts_rules where rule_key = ${r.ruleKey}
      returning id, version_no`;
    const row = rows[0] as { id: string; version_no: number };
    for (const input of r.inputs) await s`insert into ops.ts_rule_inputs (rule_id, input_key) values (${row.id}, ${input})`;
    return { ruleId: row.id, versionNo: row.version_no };
  });
}

export async function findRule(tx: DbTransaction, ruleId: string): Promise<RuleRow | null> {
  const rows = await sql(tx)<{ id: string; rule_key: string; version_no: number; status: RuleRow['status']; signal_type: string; severity_default: string; detector_kind: string; params: Record<string, unknown>; evaluation_mode: RuleRow['evaluationMode']; inputs: string[] | null }[]>`
    select r.id, r.rule_key, r.version_no, r.status, r.signal_type, r.severity_default, r.detector_kind, r.params, r.evaluation_mode,
           (select array_agg(i.input_key order by i.input_key) from ops.ts_rule_inputs i where i.rule_id = r.id) as inputs
      from ops.ts_rules r where r.id = ${ruleId}`;
  const r = rows[0];
  return r ? { id: r.id, ruleKey: r.rule_key, versionNo: r.version_no, status: r.status, signalType: r.signal_type, severityDefault: r.severity_default, detectorKind: r.detector_kind, params: r.params, evaluationMode: r.evaluation_mode, inputs: r.inputs ?? [] } : null;
}

export async function activeRuleByKey(tx: DbTransaction, ruleKey: string): Promise<RuleRow | null> {
  const rows = await sql(tx)<{ id: string }[]>`select id from ops.ts_rules where rule_key = ${ruleKey} and status = 'active'`;
  return rows[0] ? findRule(tx, rows[0].id) : null;
}

export async function listRules(tx: DbTransaction, status?: string): Promise<RuleRow[]> {
  const rows = await sql(tx)<{ id: string }[]>`select id from ops.ts_rules where (${status ?? null}::text is null or status = ${status ?? null}) order by rule_key, version_no desc`;
  const out: RuleRow[] = [];
  for (const r of rows) {
    const full = await findRule(tx, r.id);
    if (full) out.push(full);
  }
  return out;
}

export async function setRuleStatus(writer: DbTransaction, ruleId: string, from: string, to: 'active' | 'retired', userId: string | null) {
  return guarded(writer, (s) =>
    to === 'active'
      ? s<{ id: string }[]>`update ops.ts_rules set status = 'active', activated_at = now(), activated_by = ${userId}::uuid where id = ${ruleId} and status = ${from} returning id`
      : s<{ id: string }[]>`update ops.ts_rules set status = 'retired', retired_at = now() where id = ${ruleId} and status = ${from} returning id`,
  );
}

export interface SignalRow {
  readonly id: string;
  readonly status: 'new' | 'triaged_to_case' | 'dismissed' | 'merged';
  readonly severity: 'low' | 'medium' | 'high' | 'critical';
  readonly signalType: string;
  readonly subjectPractitionerId: string;
  readonly labOrgId: string | null;
  readonly caseId: string | null;
  readonly dismissedDrId: string | null;
  readonly sourceKind: string;
  readonly ruleId: string | null;
  readonly detectedAt: string;
}

const signalCols = `id, status, severity, signal_type, subject_practitioner_id, lab_org_id, case_id, dismissed_dr_id, source_kind, rule_id, detected_at`;
type SignalSql = { id: string; status: SignalRow['status']; severity: SignalRow['severity']; signal_type: string; subject_practitioner_id: string; lab_org_id: string | null; case_id: string | null; dismissed_dr_id: string | null; source_kind: string; rule_id: string | null; detected_at: Date };
const toSignal = (r: SignalSql): SignalRow => ({ id: r.id, status: r.status, severity: r.severity, signalType: r.signal_type, subjectPractitionerId: r.subject_practitioner_id, labOrgId: r.lab_org_id, caseId: r.case_id, dismissedDrId: r.dismissed_dr_id, sourceKind: r.source_kind, ruleId: r.rule_id, detectedAt: atReq(r.detected_at) });

export async function findSignal(tx: DbTransaction, id: string): Promise<SignalRow | null> {
  const rows = await sql(tx).unsafe<SignalSql[]>(`select ${signalCols} from ops.ts_signals where id = $1`, [id]);
  return rows[0] ? toSignal(rows[0]) : null;
}

export async function findSignalByDedupe(tx: DbTransaction, dedupeKey: string): Promise<SignalRow | null> {
  const rows = await sql(tx).unsafe<SignalSql[]>(`select ${signalCols} from ops.ts_signals where dedupe_key = $1`, [dedupeKey]);
  return rows[0] ? toSignal(rows[0]) : null;
}

export async function insertSignal(
  writer: DbTransaction,
  s0: {
    sourceKind: string; ruleId: string | null; sourceEventId: string | null; sourceRef: string | null; signalType: string; severity: string;
    subjectPractitionerId: string; labOrgId: string | null; reporterKind: string | null; reporterUserId: string | null; reportText: string | null;
    facts: Record<string, unknown>; detectedAt: string; dedupeKey: string;
  },
) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.ts_signals (source_kind, rule_id, source_event_id, source_ref, signal_type, severity, subject_practitioner_id, lab_org_id,
      reporter_kind, reporter_user_id, report_text, facts, facts_schema_version, detected_at, status, dedupe_key)
    values (${s0.sourceKind}, ${s0.ruleId}::uuid, ${s0.sourceEventId}::uuid, ${s0.sourceRef}, ${s0.signalType}, ${s0.severity}, ${s0.subjectPractitionerId}::uuid,
      ${s0.labOrgId}::uuid, ${s0.reporterKind}, ${s0.reporterUserId}::uuid, ${s0.reportText}, ${s.json(s0.facts as never)}, 1, ${s0.detectedAt}::timestamptz, 'new', ${s0.dedupeKey})
    on conflict (dedupe_key) do nothing returning id`);
}

export async function dismissSignal(writer: DbTransaction, id: string, reasonCode: string, drId: string) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    update ops.ts_signals set status = 'dismissed', dismissed_reason_code = ${reasonCode}, dismissed_dr_id = ${drId}::uuid where id = ${id} and status = 'new' returning id`);
}

export async function reopenSignal(writer: DbTransaction, id: string) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    update ops.ts_signals set status = 'new', dismissed_reason_code = null, dismissed_dr_id = null where id = ${id} and status = 'dismissed' returning id`);
}

export async function mergeSignal(writer: DbTransaction, id: string, into: string) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    update ops.ts_signals set status = 'merged', merged_into_signal_id = ${into}::uuid where id = ${id} and status = 'new' returning id`);
}

export async function triageSignal(writer: DbTransaction, id: string, caseId: string, isIndependent: boolean) {
  return guarded(writer, async (s) => {
    const updated = await s<{ id: string }[]>`update ops.ts_signals set status = 'triaged_to_case', case_id = ${caseId}::uuid where id = ${id} and status = 'new' returning id`;
    if (updated.length === 0) return false;
    await s`insert into ops.case_signals (case_id, signal_id, is_independent) values (${caseId}::uuid, ${id}::uuid, ${isIndependent}) on conflict (case_id, signal_id) do nothing`;
    return true;
  });
}

/** The running clock of a subject (ops clocks are subject-scoped). */
export async function openClockOf(tx: DbTransaction, clockCode: string, subjectType: string, subjectId: string): Promise<string | null> {
  const rows = await sql(tx)<{ id: string }[]>`select id from platform.sla_clocks where clock_code = ${clockCode} and subject_type = ${subjectType} and subject_id = ${subjectId}::uuid and status <> 'stopped' order by started_at desc limit 1`;
  return rows[0]?.id ?? null;
}

export async function signalsForTriageAgeing(tx: DbTransaction): Promise<{ id: string; severity: string; detectedAt: string }[]> {
  const rows = await sql(tx)<{ id: string; severity: string; detected_at: Date }[]>`select id, severity, detected_at from ops.ts_signals where status = 'new' order by detected_at`;
  return rows.map((r) => ({ id: r.id, severity: r.severity, detectedAt: atReq(r.detected_at) }));
}

export { at };
