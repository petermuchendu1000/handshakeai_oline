/**
 * Reviews, issues and issue messages (16 §2.2, §3.2, §3.3, §4.2).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface ReviewRow {
  id: string;
  labOrgId: string | null;
  assessmentId: string;
  submissionId: string;
  itemId: string;
  authorPractitionerId: string;
  reviewKind: 'standard' | 'double_blind' | 'item_adjudication' | 'escalation' | 'challenge';
  isDecisive: boolean;
  refereePractitionerId: string;
  refereeQualificationId: string;
  fieldId: string;
  isAdjacentField: boolean;
  standardVersionId: string;
  challengeId: string | null;
  escalationReason: string | null;
  escalatedTo: string | null;
  blindFirst: boolean;
  ownVerdict: Record<string, unknown> | null;
  ownVerdictRecordedAt: string | null;
  revealedAt: string | null;
  status: 'in_progress' | 'decided' | 'released' | 'voided';
  decision: string | null;
  band: string | null;
  outcomeType: string | null;
  coverMessage: string | null;
  isExemplary: boolean;
  reworkRound: number;
  workSessionId: string | null;
  reservedUntil: string | null;
  startedAt: string;
  decidedAt: string | null;
}

const REVIEW_COLUMNS = `id, lab_org_id as "labOrgId", assessment_id as "assessmentId", submission_id as "submissionId", item_id as "itemId",
  author_practitioner_id as "authorPractitionerId", review_kind as "reviewKind", is_decisive as "isDecisive",
  referee_practitioner_id as "refereePractitionerId", referee_qualification_id as "refereeQualificationId", field_id as "fieldId",
  is_adjacent_field as "isAdjacentField", standard_version_id as "standardVersionId", challenge_id as "challengeId",
  escalation_reason as "escalationReason", escalated_to as "escalatedTo", blind_first as "blindFirst", own_verdict as "ownVerdict",
  own_verdict_recorded_at as "ownVerdictRecordedAt", revealed_at as "revealedAt", status, decision, band, outcome_type as "outcomeType",
  cover_message as "coverMessage", is_exemplary as "isExemplary", rework_round as "reworkRound", work_session_id as "workSessionId",
  reserved_until as "reservedUntil", started_at as "startedAt", decided_at as "decidedAt"`;

const mapReview = (r: ReviewRow): ReviewRow => ({
  ...r,
  ownVerdictRecordedAt: iso(r.ownVerdictRecordedAt),
  revealedAt: iso(r.revealedAt),
  reservedUntil: iso(r.reservedUntil),
  startedAt: iso(r.startedAt) as string,
  decidedAt: iso(r.decidedAt),
});

export async function reviewById(tx: DbTransaction, id: string, forUpdate = false): Promise<ReviewRow | null> {
  const rows = await q(tx).unsafe<ReviewRow[]>(`select ${REVIEW_COLUMNS} from quality.reviews where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapReview(rows[0]) : null;
}

export async function reviewsForAssessment(tx: DbTransaction, assessmentId: string): Promise<ReviewRow[]> {
  const rows = await q(tx).unsafe<ReviewRow[]>(`select ${REVIEW_COLUMNS} from quality.reviews where assessment_id = $1 order by started_at`, [assessmentId]);
  return rows.map(mapReview);
}

export async function decisiveReviewForAssessment(tx: DbTransaction, assessmentId: string): Promise<ReviewRow | null> {
  const rows = await q(tx).unsafe<ReviewRow[]>(
    `select ${REVIEW_COLUMNS} from quality.reviews where assessment_id = $1 and is_decisive and review_kind in ('standard','escalation') and status = 'decided' order by decided_at desc limit 1`,
    [assessmentId],
  );
  return rows[0] ? mapReview(rows[0]) : null;
}

export async function reviewsByIds(tx: DbTransaction, ids: readonly string[]): Promise<ReviewRow[]> {
  if (ids.length === 0) return [];
  const rows = await q(tx).unsafe<ReviewRow[]>(`select ${REVIEW_COLUMNS} from quality.reviews where id = any($1::uuid[])`, [ids as string[]]);
  return rows.map(mapReview);
}

export async function openReviewsOfReferee(tx: DbTransaction, practitionerId: string): Promise<ReviewRow[]> {
  const rows = await q(tx).unsafe<ReviewRow[]>(`select ${REVIEW_COLUMNS} from quality.reviews where referee_practitioner_id = $1 and status = 'in_progress' order by started_at`, [practitionerId]);
  return rows.map(mapReview);
}

/** Decisive reviews started by the Referee in the trailing 24 h (load cap, 16 §4.2 step 2). */
export async function decisiveStartedSince(tx: DbTransaction, practitionerId: string, sinceIso: string): Promise<number> {
  const rows = await q(tx)<{ n: number }[]>`
    select count(*)::int as n from quality.reviews where referee_practitioner_id = ${practitionerId} and is_decisive and started_at >= ${sinceIso}`;
  return rows[0]?.n ?? 0;
}

export interface QueueCandidate {
  assessmentId: string;
  submissionId: string;
  itemId: string;
  labOrgId: string | null;
  authorPractitionerId: string;
  fieldId: string;
  standardVersionId: string;
  engagementId: string | null;
  reworkRound: number;
  previousAssessmentId: string | null;
  createdAt: string;
}

/**
 * Oldest `awaiting_review` assessment the Referee may take (16 §4.2 step 1): in the given fields, never their own
 * work, not authors in the exclusion list, `FOR UPDATE SKIP LOCKED`. Rework resubmissions are held for the
 * original Referee for `holdHours` before anyone else may take them.
 */
export async function pickNextAssessment(
  tx: DbTransaction,
  input: { practitionerId: string; fieldIds: readonly string[]; projectIds: readonly string[] | null; excludedAuthorIds: readonly string[]; assessmentId: string | null; engagementId: string | null; holdHours: number; nowIso: string },
): Promise<QueueCandidate | null> {
  const rows = await q(tx)<QueueCandidate[]>`
    select a.id as "assessmentId", a.submission_id as "submissionId", a.item_id as "itemId", a.lab_org_id as "labOrgId",
           a.author_practitioner_id as "authorPractitionerId", a.field_id as "fieldId", a.standard_version_id as "standardVersionId",
           a.engagement_id as "engagementId", a.rework_round as "reworkRound", a.previous_assessment_id as "previousAssessmentId",
           a.created_at as "createdAt"
      from quality.submission_assessments a
     where a.status = 'awaiting_review'
       and a.field_id = any(${input.fieldIds as string[]})
       and a.author_practitioner_id <> ${input.practitionerId}
       and not (a.author_practitioner_id = any(${input.excludedAuthorIds as string[]}))
       and (${input.assessmentId}::uuid is null or a.id = ${input.assessmentId}::uuid)
       and (${input.engagementId}::uuid is null or a.engagement_id = ${input.engagementId}::uuid)
       and (${input.projectIds === null} or a.lab_org_id is null or exists (
             select 1 from quality.referee_assignments ra
              where ra.practitioner_id = ${input.practitionerId} and ra.status = 'active' and ra.lab_org_id = a.lab_org_id
                and (ra.engagement_id is null or ra.engagement_id = a.engagement_id)))
       and (a.previous_assessment_id is null
            or a.created_at < ${input.nowIso}::timestamptz - make_interval(hours => ${input.holdHours})
            or exists (select 1 from quality.reviews r where r.assessment_id = a.previous_assessment_id
                        and r.referee_practitioner_id = ${input.practitionerId} and r.is_decisive))
     order by (a.previous_assessment_id is not null and exists (select 1 from quality.reviews r where r.assessment_id = a.previous_assessment_id
                        and r.referee_practitioner_id = ${input.practitionerId})) desc, a.created_at
     limit 1
     for update of a skip locked`;
  const r = rows[0];
  return r ? { ...r, createdAt: iso(r.createdAt) as string } : null;
}

export interface NewReview {
  labOrgId: string | null;
  assessmentId: string;
  submissionId: string;
  itemId: string;
  authorPractitionerId: string;
  reviewKind: ReviewRow['reviewKind'];
  refereePractitionerId: string;
  refereeQualificationId: string;
  fieldId: string;
  isAdjacentField: boolean;
  standardVersionId: string;
  challengeId: string | null;
  escalationReason: string | null;
  escalatedTo: string | null;
  blindFirst: boolean;
  reworkRound: number;
  reservedUntil: string;
}

export async function insertReview(sql: Sql, r: NewReview): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.reviews (lab_org_id, assessment_id, submission_id, item_id, author_practitioner_id, review_kind, is_decisive,
      referee_practitioner_id, referee_qualification_id, field_id, is_adjacent_field, standard_version_id, challenge_id,
      escalation_reason, escalated_to, blind_first, rework_round, reserved_until)
    values (${r.labOrgId}, ${r.assessmentId}, ${r.submissionId}, ${r.itemId}, ${r.authorPractitionerId}, ${r.reviewKind},
      ${r.reviewKind !== 'double_blind'}, ${r.refereePractitionerId}, ${r.refereeQualificationId}, ${r.fieldId}, ${r.isAdjacentField},
      ${r.standardVersionId}, ${r.challengeId}, ${r.escalationReason}, ${r.escalatedTo}, ${r.blindFirst}, ${r.reworkRound}, ${r.reservedUntil})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function recordOwnVerdict(sql: Sql, reviewId: string, verdict: Record<string, unknown>, at: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.reviews set own_verdict = ${sql.json(verdict as never)}, own_verdict_schema_version = 1,
           own_verdict_recorded_at = ${at}, revealed_at = ${at}
     where id = ${reviewId} and status = 'in_progress' and own_verdict is null returning id`;
  return rows.length === 1;
}

export async function revealReview(sql: Sql, reviewId: string, at: string): Promise<void> {
  await sql`update quality.reviews set revealed_at = coalesce(revealed_at, ${at}) where id = ${reviewId} and status = 'in_progress'`;
}

export async function decideReview(
  sql: Sql,
  reviewId: string,
  d: { decision: string; band: string | null; outcomeType: string; coverMessage: string | null; isExemplary: boolean; decidedAt: string; escalationReason?: string | null; escalatedTo?: string | null },
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.reviews set status = 'decided', decision = ${d.decision}, band = ${d.band}, outcome_type = ${d.outcomeType},
           cover_message = ${d.coverMessage}, is_exemplary = ${d.isExemplary}, decided_at = ${d.decidedAt},
           escalation_reason = coalesce(${d.escalationReason ?? null}, escalation_reason),
           escalated_to = coalesce(${d.escalatedTo ?? null}, escalated_to), reserved_until = null
     where id = ${reviewId} and status = 'in_progress' returning id`;
  return rows.length === 1;
}

export async function endReview(sql: Sql, reviewId: string, to: 'released' | 'voided'): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update quality.reviews set status = ${to}, reserved_until = null where id = ${reviewId} and status = 'in_progress' returning id`;
  return rows.length === 1;
}

export async function staleReviews(tx: DbTransaction, nowIso: string, limit: number): Promise<{ id: string; assessmentId: string }[]> {
  return q(tx)<{ id: string; assessmentId: string }[]>`
    select id, assessment_id as "assessmentId" from quality.reviews
     where status = 'in_progress' and reserved_until < ${nowIso} order by reserved_until limit ${limit}`;
}

export interface IssueRow {
  id: string;
  labOrgId: string | null;
  reviewId: string;
  issueNo: number;
  anchorKind: string;
  anchor: Record<string, unknown>;
  categoryKey: string;
  clauseId: string;
  standardVersionId: string;
  severity: 'must_fix' | 'note';
  comment: string;
  suggestedCorrection: string | null;
  status: string;
  withdrawnReason: string | null;
  carriedFromIssueId: string | null;
  deletedAt: string | null;
}

const ISSUE_COLUMNS = `id, lab_org_id as "labOrgId", review_id as "reviewId", issue_no as "issueNo", anchor_kind as "anchorKind", anchor,
  category_key as "categoryKey", clause_id as "clauseId", standard_version_id as "standardVersionId", severity, comment,
  suggested_correction as "suggestedCorrection", status, withdrawn_reason as "withdrawnReason",
  carried_from_issue_id as "carriedFromIssueId", deleted_at as "deletedAt"`;

export async function issuesForReview(tx: DbTransaction, reviewId: string, includeDeleted = false): Promise<IssueRow[]> {
  const rows = await q(tx).unsafe<IssueRow[]>(
    `select ${ISSUE_COLUMNS} from quality.review_issues where review_id = $1 ${includeDeleted ? '' : 'and deleted_at is null'} order by issue_no`,
    [reviewId],
  );
  return rows.map((r) => ({ ...r, deletedAt: iso(r.deletedAt) }));
}

export async function issueById(tx: DbTransaction, id: string): Promise<IssueRow | null> {
  const rows = await q(tx).unsafe<IssueRow[]>(`select ${ISSUE_COLUMNS} from quality.review_issues where id = $1 for update`, [id]);
  return rows[0] ? { ...rows[0], deletedAt: iso(rows[0].deletedAt) } : null;
}

export async function insertIssue(
  sql: Sql,
  i: { labOrgId: string | null; reviewId: string; anchorKind: string; anchor: Record<string, unknown>; categoryKey: string; clauseId: string; standardVersionId: string; severity: string; comment: string; suggestedCorrection: string | null; carriedFromIssueId?: string | null; status?: string },
): Promise<{ id: string; issueNo: number }> {
  const rows = await sql<{ id: string; issue_no: number }[]>`
    insert into quality.review_issues (lab_org_id, review_id, issue_no, anchor_kind, anchor, category_key, clause_id, standard_version_id,
      severity, comment, suggested_correction, carried_from_issue_id, status)
    values (${i.labOrgId}, ${i.reviewId}, coalesce((select max(issue_no) from quality.review_issues where review_id = ${i.reviewId}), 0) + 1,
      ${i.anchorKind}, ${sql.json(i.anchor as never)}, ${i.categoryKey}, ${i.clauseId}, ${i.standardVersionId}, ${i.severity}, ${i.comment},
      ${i.suggestedCorrection}, ${i.carriedFromIssueId ?? null}, ${i.status ?? 'draft'})
    returning id, issue_no`;
  const row = rows[0] as { id: string; issue_no: number };
  return { id: row.id, issueNo: row.issue_no };
}

export async function updateDraftIssue(
  sql: Sql,
  id: string,
  p: { anchorKind: string; anchor: Record<string, unknown>; categoryKey: string; clauseId: string; severity: string; comment: string; suggestedCorrection: string | null },
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.review_issues set anchor_kind = ${p.anchorKind}, anchor = ${sql.json(p.anchor as never)}, category_key = ${p.categoryKey},
           clause_id = ${p.clauseId}, severity = ${p.severity}, comment = ${p.comment}, suggested_correction = ${p.suggestedCorrection}
     where id = ${id} and status = 'draft' and deleted_at is null returning id`;
  return rows.length === 1;
}

export async function softDeleteDraftIssue(sql: Sql, id: string, at: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`update quality.review_issues set deleted_at = ${at} where id = ${id} and status = 'draft' and deleted_at is null returning id`;
  return rows.length === 1;
}

export async function softDeleteDraftsOfReview(sql: Sql, reviewId: string, at: string): Promise<void> {
  await sql`update quality.review_issues set deleted_at = ${at} where review_id = ${reviewId} and status = 'draft' and deleted_at is null`;
}

export async function openDraftIssues(sql: Sql, reviewId: string): Promise<void> {
  await sql`update quality.review_issues set status = 'open' where review_id = ${reviewId} and status = 'draft' and deleted_at is null`;
}

export async function setIssueStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { withdrawnReason?: string; resolvedAt?: string } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.review_issues set status = ${to}, withdrawn_reason = coalesce(${extra.withdrawnReason ?? null}, withdrawn_reason),
           resolved_at = coalesce(${extra.resolvedAt ?? null}::timestamptz, resolved_at)
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export interface MessageRow {
  id: string;
  issueId: string;
  authorKind: string;
  authorUserId: string | null;
  messageKind: string;
  editsMessageId: string | null;
  body: string | null;
  recordedAt: string;
}

export async function insertIssueMessage(sql: Sql, m: { labOrgId: string | null; issueId: string; authorKind: string; authorUserId: string | null; messageKind: string; editsMessageId: string | null; bodySha256: string | null }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.issue_messages (lab_org_id, issue_id, author_kind, author_user_id, message_kind, edits_message_id, body_sha256)
    values (${m.labOrgId}, ${m.issueId}, ${m.authorKind}, ${m.authorUserId}, ${m.messageKind}, ${m.editsMessageId}, ${m.bodySha256}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function messagesForIssues(tx: DbTransaction, issueIds: readonly string[]): Promise<MessageRow[]> {
  if (issueIds.length === 0) return [];
  const rows = await q(tx)<MessageRow[]>`
    select m.id, m.issue_id as "issueId", m.author_kind as "authorKind", m.author_user_id as "authorUserId", m.message_kind as "messageKind",
           m.edits_message_id as "editsMessageId", t.body, m.recorded_at as "recordedAt"
      from quality.issue_messages m left join quality.quality_texts t on t.text_sha256 = m.body_sha256
     where m.issue_id = any(${issueIds as string[]}) order by m.recorded_at`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string, body: r.body === '' ? null : r.body }));
}

export async function messageById(tx: DbTransaction, id: string): Promise<{ id: string; issueId: string; authorKind: string; authorUserId: string | null } | null> {
  const rows = await q(tx)<{ id: string; issueId: string; authorKind: string; authorUserId: string | null }[]>`
    select id, issue_id as "issueId", author_kind as "authorKind", author_user_id as "authorUserId" from quality.issue_messages where id = ${id}`;
  return rows[0] ?? null;
}

/** Recent decisive outcomes of an author on an engagement (W-05 "last 5 outcomes", pseudonymous). */
export async function recentOutcomesForAuthor(tx: DbTransaction, authorId: string, engagementId: string | null, limit: number): Promise<{ outcomeType: string | null; band: string | null; decidedAt: string }[]> {
  const rows = await q(tx)<{ outcomeType: string | null; band: string | null; decidedAt: string }[]>`
    select r.outcome_type as "outcomeType", r.band, r.decided_at as "decidedAt"
      from quality.reviews r join quality.submission_assessments a on a.id = r.assessment_id
     where r.author_practitioner_id = ${authorId} and r.is_decisive and r.status = 'decided'
       and (${engagementId}::uuid is null or a.engagement_id = ${engagementId}::uuid)
     order by r.decided_at desc limit ${limit}`;
  return rows.map((r) => ({ ...r, decidedAt: iso(r.decidedAt) as string }));
}
