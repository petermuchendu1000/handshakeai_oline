/**
 * Authenticity signals and investigations (16 §2.2, §3.10, §3.11, §4.10).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface SignalRow {
  id: string; labOrgId: string | null; subjectPractitionerId: string; submissionId: string | null; briefId: string | null; itemId: string | null; signalType: string;
  signalClass: string; strength: string; score: number | null; ruleId: string | null; status: string; investigationId: string | null; reportedByUserId: string | null;
  details: Record<string, unknown>; createdAt: string;
}

const COLUMNS = `id, lab_org_id as "labOrgId", subject_practitioner_id as "subjectPractitionerId", submission_id as "submissionId", brief_id as "briefId",
  item_id as "itemId", signal_type as "signalType", signal_class as "signalClass", strength, score::float8 as score, rule_id as "ruleId", status,
  investigation_id as "investigationId", reported_by_user_id as "reportedByUserId", details, created_at as "createdAt"`;

export async function signalsWhere(tx: DbTransaction, where: string, params: unknown[]): Promise<SignalRow[]> {
  const rows = await q(tx).unsafe<SignalRow[]>(`select ${COLUMNS} from quality.authenticity_signals where ${where} order by created_at desc limit 500`, params as never[]);
  return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt) as string }));
}

export async function insertSignal(sql: Sql, s: { labOrgId: string | null; subjectPractitionerId: string; submissionId: string | null; briefId: string | null; itemId: string | null; signalType: string; signalClass: string; strength: string; score: number | null; ruleId: string | null; ruleVersion: string | null; details: Record<string, unknown>; status: string; suppressedReason: string | null; reportedByUserId: string | null }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.authenticity_signals (lab_org_id, subject_practitioner_id, submission_id, brief_id, item_id, signal_type, signal_class, strength, score,
      rule_id, rule_version, details, status, suppressed_reason, reported_by_user_id)
    values (${s.labOrgId}, ${s.subjectPractitionerId}, ${s.submissionId}, ${s.briefId}, ${s.itemId}, ${s.signalType}, ${s.signalClass}, ${s.strength}, ${s.score},
      ${s.ruleId}, ${s.ruleVersion}, ${sql.json(s.details as never)}, ${s.status}, ${s.suppressedReason}, ${s.reportedByUserId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function signalExists(tx: DbTransaction, ruleId: string, submissionId: string): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select exists (select 1 from quality.authenticity_signals where rule_id = ${ruleId} and submission_id = ${submissionId}) as ok`;
  return rows[0]?.ok === true;
}

export async function setSignalStatus(sql: Sql, ids: readonly string[], from: readonly string[], to: string, investigationId: string | null): Promise<number> {
  const rows = await sql<{ id: string }[]>`
    update quality.authenticity_signals set status = ${to}, investigation_id = coalesce(${investigationId}::uuid, investigation_id)
     where id = any(${ids as string[]}) and status = any(${from as string[]}) returning id`;
  return rows.length;
}

export interface InvestigationRow {
  id: string; labOrgId: string | null; subjectPractitionerId: string; projectId: string | null; status: string; independentSignalCount: number; hasNonDetectorSignal: boolean;
  analysisSha256: string | null; accountRequestedAt: string | null; accountReceivedAt: string | null; accountRequestWaived: boolean; evidenceItemIds: string[];
  aiUsePolicyRef: string | null; outcome: string | null; decisionRecordId: string | null; createdAt: string;
}

const INV = `id, lab_org_id as "labOrgId", subject_practitioner_id as "subjectPractitionerId", project_id as "projectId", status,
  independent_signal_count as "independentSignalCount", has_non_detector_signal as "hasNonDetectorSignal", analysis_sha256 as "analysisSha256",
  account_requested_at as "accountRequestedAt", account_received_at as "accountReceivedAt", account_request_waived as "accountRequestWaived",
  evidence_item_ids as "evidenceItemIds", ai_use_policy_ref as "aiUsePolicyRef", outcome, decision_record_id as "decisionRecordId", created_at as "createdAt"`;

const mapInv = (r: InvestigationRow): InvestigationRow => ({ ...r, accountRequestedAt: iso(r.accountRequestedAt), accountReceivedAt: iso(r.accountReceivedAt), createdAt: iso(r.createdAt) as string });

export async function investigationById(tx: DbTransaction, id: string, forUpdate = false): Promise<InvestigationRow | null> {
  const rows = await q(tx).unsafe<InvestigationRow[]>(`select ${INV} from quality.authenticity_investigations where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapInv(rows[0]) : null;
}

export async function investigations(tx: DbTransaction, where = 'true', params: unknown[] = []): Promise<InvestigationRow[]> {
  const rows = await q(tx).unsafe<InvestigationRow[]>(`select ${INV} from quality.authenticity_investigations where ${where} order by created_at desc limit 200`, params as never[]);
  return rows.map(mapInv);
}

export async function insertInvestigation(sql: Sql, i: { labOrgId: string | null; subjectPractitionerId: string; projectId: string | null }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.authenticity_investigations (lab_org_id, subject_practitioner_id, project_id) values (${i.labOrgId}, ${i.subjectPractitionerId}, ${i.projectId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateInvestigation(sql: Sql, id: string, p: Partial<{ status: string; independentSignalCount: number; hasNonDetectorSignal: boolean; analysisSha256: string; analystUserId: string; accountRequestedAt: string; accountReceivedAt: string; waived: boolean; waiverApproverId: string; evidenceItemIds: string[]; aiUsePolicyRef: string; outcome: string; decisionRecordId: string; decidedAt: string }>): Promise<void> {
  await sql`
    update quality.authenticity_investigations set
      status = coalesce(${p.status ?? null}, status),
      independent_signal_count = coalesce(${p.independentSignalCount ?? null}::int, independent_signal_count),
      has_non_detector_signal = coalesce(${p.hasNonDetectorSignal ?? null}::boolean, has_non_detector_signal),
      analysis_sha256 = coalesce(${p.analysisSha256 ?? null}, analysis_sha256),
      analyst_user_id = coalesce(${p.analystUserId ?? null}::uuid, analyst_user_id),
      account_requested_at = coalesce(${p.accountRequestedAt ?? null}::timestamptz, account_requested_at),
      account_received_at = coalesce(${p.accountReceivedAt ?? null}::timestamptz, account_received_at),
      account_request_waived = coalesce(${p.waived ?? null}::boolean, account_request_waived),
      waiver_legal_approver_id = coalesce(${p.waiverApproverId ?? null}::uuid, waiver_legal_approver_id),
      evidence_item_ids = coalesce(${p.evidenceItemIds ?? null}::uuid[], evidence_item_ids),
      ai_use_policy_ref = coalesce(${p.aiUsePolicyRef ?? null}, ai_use_policy_ref),
      outcome = coalesce(${p.outcome ?? null}, outcome),
      decision_record_id = coalesce(${p.decisionRecordId ?? null}::uuid, decision_record_id),
      decided_at = coalesce(${p.decidedAt ?? null}::timestamptz, decided_at)
    where id = ${id}`;
}
