/** SQL for T&S cases, findings, the evidence locker, proposals and fraud findings (25 §2.2.4–§2.2.10). */
import type { DbTransaction } from '@pantheons/kernel';
import type { GuardEvidence, GuardFinding } from '../domain/proposal-guards';
import type { CaseOutcome, CaseStage } from '../domain/state-machines';
import { at, atReq, guarded, sql } from './db';

export interface CaseRow {
  readonly id: string;
  readonly ref: string;
  readonly caseType: string;
  readonly stage: CaseStage;
  readonly subjectPractitionerId: string;
  readonly labOrgId: string | null;
  readonly caseGroupId: string | null;
  readonly origin: string;
  readonly originRef: string | null;
  readonly assignedInvestigatorId: string | null;
  readonly accountRequestStatus: 'not_requested' | 'requested' | 'received' | 'waived';
  readonly accountRequestedAt: string | null;
  readonly accountResponseDueAt: string | null;
  readonly accountReviewId: string | null;
  readonly practitionerInformedAt: string | null;
  readonly activeProposalId: string | null;
  readonly openedDrId: string;
  readonly outcome: CaseOutcome | null;
  readonly closedAt: string | null;
  readonly createdAt: string;
}

type CaseSql = {
  id: string; ref: string; case_type: string; stage: CaseStage; subject_practitioner_id: string; lab_org_id: string | null; case_group_id: string | null;
  origin: string; origin_ref: string | null; assigned_investigator_id: string | null; account_request_status: CaseRow['accountRequestStatus'];
  account_requested_at: Date | null; account_response_due_at: Date | null; account_review_id: string | null; practitioner_informed_at: Date | null;
  active_proposal_id: string | null; opened_dr_id: string; outcome: CaseOutcome | null; closed_at: Date | null; created_at: Date;
};

const toCase = (r: CaseSql): CaseRow => ({
  id: r.id, ref: r.ref, caseType: r.case_type, stage: r.stage, subjectPractitionerId: r.subject_practitioner_id, labOrgId: r.lab_org_id, caseGroupId: r.case_group_id,
  origin: r.origin, originRef: r.origin_ref, assignedInvestigatorId: r.assigned_investigator_id, accountRequestStatus: r.account_request_status,
  accountRequestedAt: at(r.account_requested_at), accountResponseDueAt: at(r.account_response_due_at), accountReviewId: r.account_review_id,
  practitionerInformedAt: at(r.practitioner_informed_at), activeProposalId: r.active_proposal_id, openedDrId: r.opened_dr_id, outcome: r.outcome,
  closedAt: at(r.closed_at), createdAt: atReq(r.created_at),
});

const CASE_COLS = `id, ref, case_type, stage, subject_practitioner_id, lab_org_id, case_group_id, origin, origin_ref, assigned_investigator_id,
  account_request_status, account_requested_at, account_response_due_at, account_review_id, practitioner_informed_at, active_proposal_id,
  opened_dr_id, outcome, closed_at, created_at`;

export async function findCase(tx: DbTransaction, id: string): Promise<CaseRow | null> {
  const rows = await sql(tx).unsafe<CaseSql[]>(`select ${CASE_COLS} from ops.ts_cases where id = $1`, [id]);
  return rows[0] ? toCase(rows[0]) : null;
}

export async function listCases(tx: DbTransaction, filter: { open: boolean; limit: number; closedSinceDays?: number }): Promise<CaseRow[]> {
  const rows = filter.open
    ? await sql(tx).unsafe<CaseSql[]>(`select ${CASE_COLS} from ops.ts_cases where stage <> 'closed' order by created_at limit $1`, [filter.limit])
    : await sql(tx).unsafe<CaseSql[]>(`select ${CASE_COLS} from ops.ts_cases where stage = 'closed' and closed_at > now() - make_interval(days => $2) order by closed_at desc limit $1`, [filter.limit, filter.closedSinceDays ?? 90]);
  return rows.map(toCase);
}

export async function casesOfSubject(tx: DbTransaction, practitionerId: string, exceptId: string): Promise<CaseRow[]> {
  const rows = await sql(tx).unsafe<CaseSql[]>(`select ${CASE_COLS} from ops.ts_cases where subject_practitioner_id = $1 and id <> $2 order by created_at desc limit 20`, [practitionerId, exceptId]);
  return rows.map(toCase);
}

export async function caseByAccountReview(tx: DbTransaction, accountReviewId: string): Promise<CaseRow | null> {
  const rows = await sql(tx).unsafe<CaseSql[]>(`select ${CASE_COLS} from ops.ts_cases where account_review_id = $1 order by created_at desc limit 1`, [accountReviewId]);
  return rows[0] ? toCase(rows[0]) : null;
}

/** The case whose restriction or fraud finding a DR is (appeal events name the original DR). */
export async function caseByDecision(tx: DbTransaction, drId: string): Promise<CaseRow | null> {
  const rows = await sql(tx).unsafe<CaseSql[]>(
    `select ${CASE_COLS} from ops.ts_cases c
      where exists (select 1 from ops.proposed_actions p where p.case_id = c.id and p.decision_dr_id = $1)
         or exists (select 1 from ops.fraud_findings f where f.case_id = c.id and f.dr_id = $1)
      limit 1`,
    [drId],
  );
  return rows[0] ? toCase(rows[0]) : null;
}

export async function caseByRestriction(tx: DbTransaction, restrictionId: string): Promise<CaseRow | null> {
  const rows = await sql(tx).unsafe<CaseSql[]>(`select ${CASE_COLS} from ops.ts_cases c where exists (select 1 from ops.proposed_actions p where p.case_id = c.id and p.restriction_id = $1) limit 1`, [restrictionId]);
  return rows[0] ? toCase(rows[0]) : null;
}

export async function insertCase(
  writer: DbTransaction,
  c: { id: string; caseType: string; subjectPractitionerId: string; labOrgId: string | null; caseGroupId: string | null; origin: string; originRef: string | null; assignedInvestigatorId: string | null; openedDrId: string },
) {
  return guarded(writer, (s) => s<{ id: string; ref: string }[]>`
    insert into ops.ts_cases (id, ref, case_type, stage, subject_practitioner_id, lab_org_id, case_group_id, origin, origin_ref, assigned_investigator_id, opened_dr_id)
    values (${c.id}::uuid, app.new_ref('TS'), ${c.caseType}, 'investigating', ${c.subjectPractitionerId}::uuid, ${c.labOrgId}::uuid, ${c.caseGroupId}::uuid,
            ${c.origin}, ${c.originRef}, ${c.assignedInvestigatorId}::uuid, ${c.openedDrId}::uuid)
    returning id, ref`);
}

export async function newId(tx: DbTransaction): Promise<string> {
  const rows = await sql(tx)<{ id: string }[]>`select app.uuid_v7() as id`;
  return rows[0]?.id as string;
}

export async function updateCase(writer: DbTransaction, id: string, expectedStage: CaseStage | null, set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const params = [id, ...cols.map((k) => set[k])];
  const where = expectedStage === null ? '' : ` and stage = $${params.length + 1}`;
  if (expectedStage !== null) params.push(expectedStage);
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.ts_cases set ${assignments} where id = $1${where} returning id`, params as never[]));
}

// ---- Findings and evidence ------------------------------------------------------------------------------------

export async function findings(tx: DbTransaction, caseId: string): Promise<(GuardFinding & { findingNo: number; ruleRefKind: string | null; statementSha256: string; recordedAt: string })[]> {
  const rows = await sql(tx)<{ id: string; finding_no: number; kind: 'assert' | 'withdraw'; finding_category: GuardFinding['category']; rule_ref_kind: string | null; rule_ref: string | null; statement_sha256: string; recorded_at: Date; withdrawn: boolean }[]>`
    select f.id, f.finding_no, f.kind, f.finding_category, f.rule_ref_kind, f.rule_ref, f.statement_sha256, f.recorded_at,
           exists (select 1 from ops.case_findings w where w.supersedes_finding_id = f.id) as withdrawn
      from ops.case_findings f where f.case_id = ${caseId} and f.kind = 'assert' order by f.finding_no`;
  return rows.map((r) => ({ id: r.id, findingNo: r.finding_no, kind: r.kind, category: r.finding_category, ruleRefKind: r.rule_ref_kind, ruleRef: r.rule_ref, statementSha256: r.statement_sha256, recordedAt: atReq(r.recorded_at), withdrawn: r.withdrawn }));
}

export async function addFinding(writer: DbTransaction, f: { caseId: string; category: string; ruleRefKind: string | null; ruleRef: string | null; statementSha256: string }) {
  return guarded(writer, (s) => s<{ id: string; finding_no: number }[]>`
    insert into ops.case_findings (case_id, finding_no, kind, finding_category, rule_ref_kind, rule_ref, statement_sha256)
    select ${f.caseId}::uuid, coalesce(max(finding_no), 0) + 1, 'assert', ${f.category}, ${f.ruleRefKind}, ${f.ruleRef}, ${f.statementSha256}
      from ops.case_findings where case_id = ${f.caseId}::uuid and kind = 'assert'
    returning id, finding_no`);
}

export async function withdrawFinding(writer: DbTransaction, finding: { id: string; caseId: string; findingNo: number; category: string }, reasonSha: string) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.case_findings (case_id, finding_no, kind, supersedes_finding_id, finding_category, statement_sha256)
    values (${finding.caseId}::uuid, ${finding.findingNo}, 'withdraw', ${finding.id}::uuid, ${finding.category}, ${reasonSha}) returning id`);
}

export async function findingCitedByApprovedProposal(tx: DbTransaction, caseId: string): Promise<boolean> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from ops.proposed_actions where case_id = ${caseId} and status = 'approved'`;
  return (rows[0]?.n ?? 0) > 0;
}

export async function locker(tx: DbTransaction, caseId: string): Promise<(GuardEvidence & { linkedAt: string })[]> {
  const rows = await sql(tx)<{ evidence_item_id: string; finding_id: string | null; evidence_role: GuardEvidence['role']; is_detector_output: boolean; is_practitioner_visible: boolean; redaction_reason_code: string | null; recorded_at: Date }[]>`
    select evidence_item_id, finding_id, evidence_role, is_detector_output, is_practitioner_visible, redaction_reason_code, recorded_at
      from ops.case_evidence_current where case_id = ${caseId} and action = 'link' order by recorded_at`;
  return rows.map((r) => ({ evidenceItemId: r.evidence_item_id, findingId: r.finding_id, role: r.evidence_role, isDetectorOutput: r.is_detector_output, isPractitionerVisible: r.is_practitioner_visible, redactionReasonCode: r.redaction_reason_code, linkedAt: atReq(r.recorded_at) }));
}

export async function linkEvidence(
  writer: DbTransaction,
  l: { caseId: string; findingId: string | null; evidenceItemId: string; role: string; isDetectorOutput: boolean; visible: boolean; redactionReasonCode: string | null; action: 'link' | 'unlink'; unlinkReasonCode: string | null },
) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.case_evidence_links (case_id, finding_id, evidence_item_id, evidence_role, is_detector_output, action, unlink_reason_code, is_practitioner_visible, redaction_reason_code)
    values (${l.caseId}::uuid, ${l.findingId}::uuid, ${l.evidenceItemId}::uuid, ${l.role}, ${l.isDetectorOutput}, ${l.action}, ${l.unlinkReasonCode}, ${l.visible}, ${l.redactionReasonCode})
    returning id`);
}

export async function caseSignals(tx: DbTransaction, caseId: string): Promise<{ signalId: string; isIndependent: boolean }[]> {
  const rows = await sql(tx)<{ signal_id: string; is_independent: boolean }[]>`select signal_id, is_independent from ops.case_signals where case_id = ${caseId} order by recorded_at`;
  return rows.map((r) => ({ signalId: r.signal_id, isIndependent: r.is_independent }));
}

// ---- Proposals --------------------------------------------------------------------------------------------------

export interface ProposalRow {
  readonly id: string;
  readonly caseId: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'proposed' | 'approved' | 'rejected' | 'withdrawn' | 'superseded';
  readonly scope: 'engagement' | 'new_briefs' | 'referee' | 'account';
  readonly engagementId: string | null;
  readonly isInterim: boolean;
  readonly reviewOn: string;
  readonly leastRestrictiveRationaleSha256: string | null;
  readonly reasonCode: string;
  readonly reasonCodeVersion: number;
  readonly reasoningSha256: string;
  readonly evidenceItemIds: string[];
  readonly payEffect: 'none' | 'hold_lines' | 'fraud_finding_required';
  readonly holdIds: string[];
  readonly noticeTemplateVersionId: string;
  readonly practitionerSnapshotSha256: string | null;
  readonly previewChecklist: Record<string, boolean>;
  readonly proposedBy: string | null;
  readonly proposedAt: string | null;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly decisionDrId: string | null;
  readonly accountReviewId: string | null;
  readonly restrictionId: string | null;
}

type ProposalSql = {
  id: string; case_id: string; version_no: number; status: ProposalRow['status']; restriction_scope: ProposalRow['scope']; engagement_id: string | null; is_interim: boolean;
  review_on: string; least_restrictive_rationale_sha256: string | null; reason_code: string; reason_code_version: number; reasoning_sha256: string; evidence_item_ids: string[];
  pay_effect: ProposalRow['payEffect']; hold_ids: string[]; notice_template_version_id: string; practitioner_snapshot_sha256: string | null; preview_checklist: Record<string, boolean>;
  proposed_by: string | null; proposed_at: Date | null; approved_by: string | null; approved_at: Date | null; decision_dr_id: string | null; account_review_id: string | null; restriction_id: string | null;
};

const PROPOSAL_COLS = `id, case_id, version_no, status, restriction_scope, engagement_id, is_interim, review_on::text as review_on, least_restrictive_rationale_sha256,
  reason_code, reason_code_version, reasoning_sha256, evidence_item_ids, pay_effect, hold_ids, notice_template_version_id, practitioner_snapshot_sha256,
  preview_checklist, proposed_by, proposed_at, approved_by, approved_at, decision_dr_id, account_review_id, restriction_id`;

const toProposal = (r: ProposalSql): ProposalRow => ({
  id: r.id, caseId: r.case_id, versionNo: r.version_no, status: r.status, scope: r.restriction_scope, engagementId: r.engagement_id, isInterim: r.is_interim, reviewOn: r.review_on,
  leastRestrictiveRationaleSha256: r.least_restrictive_rationale_sha256, reasonCode: r.reason_code, reasonCodeVersion: r.reason_code_version, reasoningSha256: r.reasoning_sha256,
  evidenceItemIds: r.evidence_item_ids, payEffect: r.pay_effect, holdIds: r.hold_ids, noticeTemplateVersionId: r.notice_template_version_id, practitionerSnapshotSha256: r.practitioner_snapshot_sha256,
  previewChecklist: r.preview_checklist, proposedBy: r.proposed_by, proposedAt: at(r.proposed_at), approvedBy: r.approved_by, approvedAt: at(r.approved_at), decisionDrId: r.decision_dr_id,
  accountReviewId: r.account_review_id, restrictionId: r.restriction_id,
});

export async function findProposal(tx: DbTransaction, id: string): Promise<ProposalRow | null> {
  const rows = await sql(tx).unsafe<ProposalSql[]>(`select ${PROPOSAL_COLS} from ops.proposed_actions where id = $1`, [id]);
  return rows[0] ? toProposal(rows[0]) : null;
}

export async function proposalsOf(tx: DbTransaction, caseId: string): Promise<ProposalRow[]> {
  const rows = await sql(tx).unsafe<ProposalSql[]>(`select ${PROPOSAL_COLS} from ops.proposed_actions where case_id = $1 order by version_no desc`, [caseId]);
  return rows.map(toProposal);
}

export async function insertProposal(
  writer: DbTransaction,
  p: { caseId: string; scope: string; engagementId: string | null; isInterim: boolean; reviewOn: string; rationaleSha: string | null; reasonCode: string; reasonCodeVersion: number; reasoningSha: string; evidenceItemIds: readonly string[]; payEffect: string; holdIds: readonly string[]; templateVersionId: string },
) {
  return guarded(writer, (s) => s<{ id: string; version_no: number }[]>`
    insert into ops.proposed_actions (case_id, version_no, status, restriction_scope, engagement_id, is_interim, review_on, least_restrictive_rationale_sha256,
      reason_code, reason_code_version, reasoning_sha256, evidence_item_ids, pay_effect, hold_ids, notice_template_version_id, preview_checklist_schema_version)
    select ${p.caseId}::uuid, coalesce(max(version_no), 0) + 1, 'draft', ${p.scope}, ${p.engagementId}::uuid, ${p.isInterim}, ${p.reviewOn}::date, ${p.rationaleSha},
           ${p.reasonCode}, ${p.reasonCodeVersion}, ${p.reasoningSha}, ${p.evidenceItemIds as string[]}::uuid[], ${p.payEffect}, ${p.holdIds as string[]}::uuid[], ${p.templateVersionId}::uuid, 1
      from ops.proposed_actions where case_id = ${p.caseId}::uuid
    returning id, version_no`);
}

export async function updateProposal(writer: DbTransaction, id: string, expected: ProposalRow['status'], set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => (k === 'preview_checklist' ? `${k} = $${i + 3}::jsonb` : `${k} = $${i + 3}`)).join(', ');
  // The object goes in as-is: postgres.js encodes a parameter under a `::jsonb` cast as JSON itself, so a
  // pre-stringified value would land as a JSON *string* and fail ck_proposed_actions__preview_checklist
  // (`jsonb_typeof(preview_checklist) = 'object'`), leaving ProposeRestriction unable to store the C4 checklist.
  const params = [id, expected, ...cols.map((k) => set[k])];
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.proposed_actions set ${assignments} where id = $1 and status = $2 returning id`, params as never[]));
}

// ---- Fraud findings -------------------------------------------------------------------------------------------------

export interface FraudRow {
  readonly id: string;
  readonly caseId: string;
  readonly status: 'proposed' | 'approved' | 'rejected' | 'withdrawn' | 'reversed';
  readonly basisFindingIds: string[];
  readonly affectedPayLineIds: string[];
  readonly amountMinor: string;
  readonly currency: string;
  readonly standardOfProofParamId: string;
  readonly reasoningSha256: string;
  readonly proposedBy: string;
  readonly proposedAt: string;
  readonly approvedBy: string | null;
  readonly approverRole: string | null;
  readonly approvedAt: string | null;
  readonly drId: string | null;
  readonly reversedAt: string | null;
}

type FraudSql = { id: string; case_id: string; status: FraudRow['status']; basis_finding_ids: string[]; affected_pay_line_ids: string[]; amount_minor: string; currency: string; standard_of_proof_param_id: string; reasoning_sha256: string; proposed_by: string; proposed_at: Date; approved_by: string | null; approver_role: string | null; approved_at: Date | null; dr_id: string | null; reversed_at: Date | null };
const FRAUD_COLS = `id, case_id, status, basis_finding_ids, affected_pay_line_ids, amount_minor::text as amount_minor, currency, standard_of_proof_param_id, reasoning_sha256, proposed_by, proposed_at, approved_by, approver_role, approved_at, dr_id, reversed_at`;
const toFraud = (r: FraudSql): FraudRow => ({ id: r.id, caseId: r.case_id, status: r.status, basisFindingIds: r.basis_finding_ids, affectedPayLineIds: r.affected_pay_line_ids, amountMinor: r.amount_minor, currency: r.currency, standardOfProofParamId: r.standard_of_proof_param_id, reasoningSha256: r.reasoning_sha256, proposedBy: r.proposed_by, proposedAt: atReq(r.proposed_at), approvedBy: r.approved_by, approverRole: r.approver_role, approvedAt: at(r.approved_at), drId: r.dr_id, reversedAt: at(r.reversed_at) });

export async function findFraud(tx: DbTransaction, id: string): Promise<FraudRow | null> {
  const rows = await sql(tx).unsafe<FraudSql[]>(`select ${FRAUD_COLS} from ops.fraud_findings where id = $1`, [id]);
  return rows[0] ? toFraud(rows[0]) : null;
}

export async function fraudOf(tx: DbTransaction, caseId: string): Promise<FraudRow[]> {
  const rows = await sql(tx).unsafe<FraudSql[]>(`select ${FRAUD_COLS} from ops.fraud_findings where case_id = $1 order by proposed_at desc`, [caseId]);
  return rows.map(toFraud);
}

export async function fraudByDr(tx: DbTransaction, drId: string): Promise<FraudRow | null> {
  const rows = await sql(tx).unsafe<FraudSql[]>(`select ${FRAUD_COLS} from ops.fraud_findings where dr_id = $1`, [drId]);
  return rows[0] ? toFraud(rows[0]) : null;
}

export async function insertFraud(writer: DbTransaction, f: { caseId: string; basis: readonly string[]; lines: readonly string[]; amountMinor: string; currency: string; standardParamId: string; reasoningSha: string; proposedBy: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.fraud_findings (case_id, status, basis_finding_ids, affected_pay_line_ids, amount_minor, currency, standard_of_proof_param_id, reasoning_sha256, proposed_by, proposed_at)
    values (${f.caseId}::uuid, 'proposed', ${f.basis as string[]}::uuid[], ${f.lines as string[]}::uuid[], ${f.amountMinor}::bigint, ${f.currency}, ${f.standardParamId}::uuid, ${f.reasoningSha}, ${f.proposedBy}::uuid, now())
    returning id`);
}

export async function updateFraud(writer: DbTransaction, id: string, expected: FraudRow['status'], set: Record<string, unknown>) {
  const cols = Object.keys(set);
  const assignments = cols.map((k, i) => `${k} = $${i + 3}`).join(', ');
  return guarded(writer, (s) => s.unsafe<{ id: string }[]>(`update ops.fraud_findings set ${assignments} where id = $1 and status = $2 returning id`, [id, expected, ...cols.map((k) => set[k])] as never[]));
}
