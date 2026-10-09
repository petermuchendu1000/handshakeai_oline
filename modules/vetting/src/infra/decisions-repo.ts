/**
 * SQL for decision drafts (A-03 panel, rule proposals), issued decisions (append-only, VET-1/2/13) and case notes
 * (12 §2.2, §3.4).
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { DraftOrigin, DraftStatus, Outcome } from '../domain/decision';
import type { InformationRequest } from '../domain/schemas';
import { at, sql } from './rows';

export interface DraftRow {
  readonly id: string;
  readonly applicationId: string;
  readonly origin: DraftOrigin;
  readonly ruleVersion: string | null;
  readonly remedyId: string | null;
  readonly outcome: Outcome;
  readonly reasonCode: string | null;
  readonly reasoning: string | null;
  readonly whatWouldChange: string | null;
  readonly bandCode: string | null;
  readonly qualificationResultId: string | null;
  readonly requestedItems: InformationRequest | null;
  readonly status: DraftStatus;
  readonly requiresSecondReview: boolean;
  readonly preparedBy: string | null;
  readonly secondReviewerId: string | null;
  readonly previewSnapshotSha256: string | null;
  readonly capacitySnapshot: Record<string, unknown> | null;
  readonly issuedDecisionId: string | null;
  readonly createdAt: Instant;
  readonly lockVersion: number;
}

type DraftSql = {
  id: string; application_id: string; origin: DraftOrigin; rule_version: string | null; remedy_id: string | null; outcome: Outcome; reason_code: string | null; reasoning: string | null;
  what_would_change: string | null; band_code: string | null; qualification_result_id: string | null; requested_items: InformationRequest | null; status: DraftStatus;
  requires_second_review: boolean; prepared_by: string | null; second_reviewer_id: string | null; preview_snapshot_sha256: string | null; capacity_snapshot: Record<string, unknown> | null;
  issued_decision_id: string | null; created_at: Date; lock_version: number;
};
const DRAFT_COLUMNS = `id, application_id, origin, rule_version, remedy_id, outcome, reason_code, reasoning, what_would_change, band_code, qualification_result_id,
  requested_items, status, requires_second_review, prepared_by, second_reviewer_id, preview_snapshot_sha256, capacity_snapshot, issued_decision_id, created_at, lock_version`;
function mapDraft(r: DraftSql): DraftRow {
  return {
    id: r.id, applicationId: r.application_id, origin: r.origin, ruleVersion: r.rule_version, remedyId: r.remedy_id, outcome: r.outcome, reasonCode: r.reason_code,
    reasoning: r.reasoning, whatWouldChange: r.what_would_change, bandCode: r.band_code, qualificationResultId: r.qualification_result_id, requestedItems: r.requested_items,
    status: r.status, requiresSecondReview: r.requires_second_review, preparedBy: r.prepared_by, secondReviewerId: r.second_reviewer_id,
    previewSnapshotSha256: r.preview_snapshot_sha256, capacitySnapshot: r.capacity_snapshot, issuedDecisionId: r.issued_decision_id, createdAt: at(r.created_at) as Instant,
    lockVersion: r.lock_version,
  };
}

export async function getDraft(tx: DbTransaction, draftId: string, forUpdate = false): Promise<DraftRow | null> {
  const rows = await sql(tx).unsafe<DraftSql[]>(`select ${DRAFT_COLUMNS} from vetting.vetting_decision_drafts where id = $1${forUpdate ? ' for update' : ''}`, [draftId]);
  return rows[0] ? mapDraft(rows[0]) : null;
}

export async function openDraftFor(tx: DbTransaction, applicationId: string): Promise<DraftRow | null> {
  const rows = await sql(tx).unsafe<DraftSql[]>(`select ${DRAFT_COLUMNS} from vetting.vetting_decision_drafts where application_id = $1 and status in ('drafting','awaiting_second_review')`, [applicationId]);
  return rows[0] ? mapDraft(rows[0]) : null;
}

export async function listDrafts(tx: DbTransaction, filter: { origin?: DraftOrigin; statuses: readonly DraftStatus[]; applicationIds?: readonly string[]; limit: number }): Promise<DraftRow[]> {
  const rows = await sql(tx).unsafe<DraftSql[]>(
    `select ${DRAFT_COLUMNS} from vetting.vetting_decision_drafts
      where status = any($1::text[]) and ($2::text is null or origin = $2) and ($3::uuid[] is null or application_id = any($3::uuid[]))
      order by created_at limit $4`,
    [[...filter.statuses], filter.origin ?? null, filter.applicationIds ? [...filter.applicationIds] : null, filter.limit],
  );
  return rows.map(mapDraft);
}

export async function insertDraft(
  writer: DbTransaction,
  d: {
    applicationId: string; origin: DraftOrigin; ruleVersion: string | null; remedyId: string | null; outcome: Outcome; reasonCode: string | null; reasoning: string | null;
    whatWouldChange: string | null; bandCode: string | null; qualificationResultId: string | null; requestedItems: InformationRequest | null; requiresSecondReview: boolean;
    preparedBy: string | null; previewSnapshotSha256: string | null; capacitySnapshot: Record<string, unknown> | null;
  },
): Promise<string> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    insert into vetting.vetting_decision_drafts (application_id, origin, rule_version, remedy_id, outcome, reason_code, reasoning, what_would_change, band_code,
      qualification_result_id, requested_items, requires_second_review, prepared_by, preview_snapshot_sha256, capacity_snapshot)
    values (${d.applicationId}, ${d.origin}, ${d.ruleVersion}, ${d.remedyId}, ${d.outcome}, ${d.reasonCode}, ${d.reasoning}, ${d.whatWouldChange}, ${d.bandCode},
      ${d.qualificationResultId}, ${d.requestedItems === null ? null : s.json(d.requestedItems as never)}, ${d.requiresSecondReview}, ${d.preparedBy},
      ${d.previewSnapshotSha256}, ${d.capacitySnapshot === null ? null : s.json(d.capacitySnapshot as never)})
    returning id`;
  return rows[0]?.id as string;
}

export interface DraftPatch {
  outcome?: Outcome;
  reasonCode?: string | null;
  reasoning?: string | null;
  whatWouldChange?: string | null;
  bandCode?: string | null;
  qualificationResultId?: string | null;
  status?: DraftStatus;
  requiresSecondReview?: boolean;
  preparedBy?: string | null;
  secondReviewerId?: string | null;
  previewSnapshotSha256?: string | null;
  capacitySnapshot?: Record<string, unknown> | null;
  issuedDecisionId?: string | null;
}
const DRAFT_PATCH: Record<keyof DraftPatch, string> = {
  outcome: 'outcome', reasonCode: 'reason_code', reasoning: 'reasoning', whatWouldChange: 'what_would_change', bandCode: 'band_code', qualificationResultId: 'qualification_result_id',
  status: 'status', requiresSecondReview: 'requires_second_review', preparedBy: 'prepared_by', secondReviewerId: 'second_reviewer_id',
  previewSnapshotSha256: 'preview_snapshot_sha256', capacitySnapshot: 'capacity_snapshot', issuedDecisionId: 'issued_decision_id',
};

export async function updateDraft(writer: DbTransaction, draftId: string, patch: DraftPatch, expectedLockVersion?: number): Promise<boolean> {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof DraftPatch, unknown][];
  if (entries.length === 0) return true;
  const params: unknown[] = [draftId, ...entries.map(([k, v]) => (k === 'capacitySnapshot' && v !== null ? JSON.stringify(v) : v))];
  let where = 'id = $1';
  if (expectedLockVersion !== undefined) {
    params.push(expectedLockVersion);
    where += ` and lock_version = $${params.length}`;
  }
  const sets = entries.map(([k], i) => (k === 'capacitySnapshot' ? `${DRAFT_PATCH[k]} = $${i + 2}::jsonb` : `${DRAFT_PATCH[k]} = $${i + 2}`));
  const rows = await sql(writer).unsafe<{ id: string }[]>(`update vetting.vetting_decision_drafts set ${sets.join(', ')} where ${where} returning id`, params as never[]);
  return rows.length === 1;
}

/** Open drafts of an application become `superseded` (withdrawal, information request, checklist reopened). */
export async function supersedeOpenDrafts(writer: DbTransaction, applicationId: string): Promise<number> {
  const rows = await sql(writer)<{ id: string }[]>`update vetting.vetting_decision_drafts set status = 'superseded' where application_id = ${applicationId} and status in ('drafting','awaiting_second_review') returning id`;
  return rows.length;
}

// ---- vetting_decisions ----------------------------------------------------------------------------------------

export interface DecisionRow {
  readonly id: string;
  readonly applicationId: string;
  readonly practitionerId: string;
  readonly fieldId: string;
  readonly outcome: Outcome;
  readonly reasonCode: string;
  readonly reasoningSha256: string;
  readonly whatWouldChangeSha256: string | null;
  readonly bandCode: string | null;
  readonly qualificationResultId: string | null;
  readonly capacitySnapshot: Record<string, unknown> | null;
  readonly decidedBy: string;
  readonly decidedByRoleLabel: string;
  readonly secondApproverId: string | null;
  readonly decisionRecordId: string;
  readonly draftId: string | null;
  readonly reviewRoute: 'appeal' | 'challenge' | 'none' | null;
  readonly reviewDeadlineOn: string | null;
  readonly reapplyAvailableOn: string | null;
  readonly cause: 'initial' | 'appeal_outcome' | 'result_revision';
  readonly remedyId: string | null;
  readonly supersedesDecisionId: string | null;
  readonly issuedAt: Instant;
}

export async function insertDecision(writer: DbTransaction, d: Omit<DecisionRow, 'id'>): Promise<string> {
  const s = sql(writer);
  const rows = await s<{ id: string }[]>`
    insert into vetting.vetting_decisions (application_id, practitioner_id, field_id, outcome, reason_code, reasoning_sha256, what_would_change_sha256, band_code,
      qualification_result_id, capacity_snapshot, decided_by, decided_by_role_label, second_approver_id, decision_record_id, draft_id, review_route,
      review_deadline_on, reapply_available_on, cause, remedy_id, supersedes_decision_id, issued_at, recorded_by)
    values (${d.applicationId}, ${d.practitionerId}, ${d.fieldId}, ${d.outcome}, ${d.reasonCode}, ${d.reasoningSha256}, ${d.whatWouldChangeSha256}, ${d.bandCode},
      ${d.qualificationResultId}, ${d.capacitySnapshot === null ? null : s.json(d.capacitySnapshot as never)}, ${d.decidedBy}, ${d.decidedByRoleLabel},
      ${d.secondApproverId}, ${d.decisionRecordId}, ${d.draftId}, ${d.reviewRoute}, ${d.reviewDeadlineOn}, ${d.reapplyAvailableOn}, ${d.cause}, ${d.remedyId},
      ${d.supersedesDecisionId}, ${d.issuedAt}, app.uid())
    returning id`;
  return rows[0]?.id as string;
}

type DecisionSql = {
  id: string; application_id: string; practitioner_id: string; field_id: string; outcome: Outcome; reason_code: string; reasoning_sha256: string; what_would_change_sha256: string | null;
  band_code: string | null; qualification_result_id: string | null; capacity_snapshot: Record<string, unknown> | null; decided_by: string; decided_by_role_label: string;
  second_approver_id: string | null; decision_record_id: string; draft_id: string | null; review_route: DecisionRow['reviewRoute']; review_deadline_on: string | null;
  reapply_available_on: string | null; cause: DecisionRow['cause']; remedy_id: string | null; supersedes_decision_id: string | null; issued_at: Date;
};
function mapDecision(r: DecisionSql): DecisionRow {
  return {
    id: r.id, applicationId: r.application_id, practitionerId: r.practitioner_id, fieldId: r.field_id, outcome: r.outcome, reasonCode: r.reason_code, reasoningSha256: r.reasoning_sha256,
    whatWouldChangeSha256: r.what_would_change_sha256, bandCode: r.band_code, qualificationResultId: r.qualification_result_id, capacitySnapshot: r.capacity_snapshot,
    decidedBy: r.decided_by, decidedByRoleLabel: r.decided_by_role_label, secondApproverId: r.second_approver_id, decisionRecordId: r.decision_record_id, draftId: r.draft_id,
    reviewRoute: r.review_route, reviewDeadlineOn: r.review_deadline_on, reapplyAvailableOn: r.reapply_available_on, cause: r.cause, remedyId: r.remedy_id,
    supersedesDecisionId: r.supersedes_decision_id, issuedAt: at(r.issued_at) as Instant,
  };
}
const DECISION_COLUMNS = `id, application_id, practitioner_id, field_id, outcome, reason_code, reasoning_sha256, what_would_change_sha256, band_code, qualification_result_id,
  capacity_snapshot, decided_by, decided_by_role_label, second_approver_id, decision_record_id, draft_id, review_route, review_deadline_on::text as review_deadline_on,
  reapply_available_on::text as reapply_available_on, cause, remedy_id, supersedes_decision_id, issued_at`;

/** Staff and system read (base table; the owner reads `my_decisions_v`, D-40). */
export async function decisionsOf(tx: DbTransaction, applicationId: string): Promise<DecisionRow[]> {
  const rows = await sql(tx).unsafe<DecisionSql[]>(`select ${DECISION_COLUMNS} from vetting.vetting_decisions where application_id = $1 order by issued_at, id`, [applicationId]);
  return rows.map(mapDecision);
}

export async function getDecision(tx: DbTransaction, decisionId: string): Promise<DecisionRow | null> {
  const rows = await sql(tx).unsafe<DecisionSql[]>(`select ${DECISION_COLUMNS} from vetting.vetting_decisions where id = $1`, [decisionId]);
  return rows[0] ? mapDecision(rows[0]) : null;
}

export interface MyDecisionRow {
  readonly id: string;
  readonly applicationId: string;
  readonly outcome: Outcome;
  readonly reasonCode: string;
  readonly bandCode: string | null;
  readonly qualificationResultId: string | null;
  readonly decidedByRoleLabel: string;
  readonly reviewRoute: 'appeal' | 'challenge' | 'none' | null;
  readonly reviewDeadlineOn: string | null;
  readonly reapplyAvailableOn: string | null;
  readonly decisionRecordId: string;
  readonly cause: 'initial' | 'appeal_outcome' | 'result_revision';
  readonly whatWouldChangeSha256: string | null;
  readonly issuedAt: Instant;
}

/** The practitioner's own decisions through `my_decisions_v`: role, level and field of the decider only (D-40, VET-17). */
export async function myDecisions(tx: DbTransaction, applicationIds: readonly string[]): Promise<MyDecisionRow[]> {
  if (applicationIds.length === 0) return [];
  const s = sql(tx);
  const rows = await s<{ id: string; application_id: string; outcome: Outcome; reason_code: string; band_code: string | null; qualification_result_id: string | null; decided_by_role_label: string; review_route: MyDecisionRow['reviewRoute']; review_deadline_on: string | null; reapply_available_on: string | null; decision_record_id: string; cause: MyDecisionRow['cause']; what_would_change_sha256: string | null; issued_at: Date }[]>`
    select id, application_id, outcome, reason_code, band_code, qualification_result_id, decided_by_role_label, review_route, review_deadline_on::text as review_deadline_on,
           reapply_available_on::text as reapply_available_on, decision_record_id, cause, what_would_change_sha256, issued_at
      from vetting.my_decisions_v where application_id = any(${s.array(applicationIds as string[])}::uuid[]) order by issued_at, id`;
  return rows.map((r) => ({
    id: r.id, applicationId: r.application_id, outcome: r.outcome, reasonCode: r.reason_code, bandCode: r.band_code, qualificationResultId: r.qualification_result_id,
    decidedByRoleLabel: r.decided_by_role_label, reviewRoute: r.review_route, reviewDeadlineOn: r.review_deadline_on, reapplyAvailableOn: r.reapply_available_on,
    decisionRecordId: r.decision_record_id, cause: r.cause, whatWouldChangeSha256: r.what_would_change_sha256, issuedAt: at(r.issued_at) as Instant,
  }));
}

// ---- case_notes ---------------------------------------------------------------------------------------------------

export async function insertCaseNote(writer: DbTransaction, n: { applicationId: string; authorId: string; body: string }): Promise<string> {
  const rows = await sql(writer)<{ id: string }[]>`insert into vetting.case_notes (application_id, author_id, body) values (${n.applicationId}, ${n.authorId}, ${n.body}) returning id`;
  return rows[0]?.id as string;
}

export async function listCaseNotes(tx: DbTransaction, applicationId: string): Promise<{ id: string; authorId: string; body: string; createdAt: Instant }[]> {
  const rows = await sql(tx)<{ id: string; author_id: string; body: string; created_at: Date }[]>`
    select id, author_id, body, created_at from vetting.case_notes where application_id = ${applicationId} and deleted_at is null order by created_at`;
  return rows.map((r) => ({ id: r.id, authorId: r.author_id, body: r.body, createdAt: at(r.created_at) as Instant }));
}
