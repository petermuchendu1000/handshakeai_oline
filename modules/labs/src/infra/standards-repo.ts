/**
 * SQL for Standards, versions, clauses, clause comments, approvals, releases and training modules (13 §2.2,
 * §3.8–§3.11). Rule Lock is enforced by the triggers for every role; these functions only issue the statements.
 */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { ChangeType, ClauseKind, StandardVersionStatus } from '../domain/enums';
import { iso, isoReq, sqlOf } from './sql';

export interface StandardRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly title: string;
  readonly slug: string;
  readonly fieldId: string;
  readonly liveVersionId: string | null;
  readonly status: 'active' | 'retired';
}

interface StandardDb { id: string; lab_org_id: string; project_id: string; title: string; slug: string; field_id: string; live_version_id: string | null; status: 'active' | 'retired' }
const toStandard = (r: StandardDb): StandardRow => ({ id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, title: r.title, slug: r.slug, fieldId: r.field_id, liveVersionId: r.live_version_id, status: r.status });

export async function getStandard(tx: DbTransaction, standardId: string): Promise<StandardRow | null> {
  const rows = await sqlOf(tx)<StandardDb[]>`select id, lab_org_id, project_id, title, slug, field_id, live_version_id, status from labs.standards where id = ${standardId}`;
  return rows[0] ? toStandard(rows[0]) : null;
}

export async function listStandardsForProject(tx: DbTransaction, projectId: string): Promise<StandardRow[]> {
  const rows = await sqlOf(tx)<StandardDb[]>`select id, lab_org_id, project_id, title, slug, field_id, live_version_id, status from labs.standards where project_id = ${projectId} order by created_at`;
  return rows.map(toStandard);
}

export async function insertStandard(tx: DbTransaction, s: { labOrgId: string; projectId: string; title: string; slug: string; fieldId: string }): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`insert into labs.standards (lab_org_id, project_id, title, slug, field_id)
    values (${s.labOrgId}, ${s.projectId}, ${s.title}, ${s.slug}, ${s.fieldId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function slugTaken(tx: DbTransaction, projectId: string, slug: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from labs.standards where project_id = ${projectId} and slug = ${slug}`;
  return rows.length > 0;
}

export async function setLiveVersion(tx: DbTransaction, standardId: string, versionId: string): Promise<void> {
  await sqlOf(tx)`update labs.standards set live_version_id = ${versionId}, lock_version = lock_version + 1 where id = ${standardId}`;
}

export async function retireStandard(tx: DbTransaction, standardId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standards set status = 'retired', lock_version = lock_version + 1 where id = ${standardId} and status = 'active' returning id`;
  return rows.length === 1;
}

export interface StandardVersionRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly standardId: string;
  readonly versionNo: number;
  readonly versionLabel: string;
  readonly status: StandardVersionStatus;
  readonly basedOnVersionId: string | null;
  readonly scoringScheme: unknown;
  readonly proposedChangeType: ChangeType | null;
  readonly changeSummary: string | null;
  readonly contentSha256: string | null;
  readonly submittedAt: Instant | null;
  readonly submittedBy: string | null;
  readonly authorActorKind: string;
  readonly createdBy: string | null;
  readonly scheduledAt: Instant | null;
  readonly effectiveAt: Instant | null;
  readonly supersededAt: Instant | null;
  readonly contentDeletedAt: Instant | null;
  readonly createdAt: Instant;
}

interface VersionDb {
  id: string; lab_org_id: string; standard_id: string; version_no: number; version_label: string; status: StandardVersionStatus; based_on_version_id: string | null;
  scoring_scheme: unknown; proposed_change_type: ChangeType | null; change_summary: string | null; content_sha256: string | null; submitted_at: Date | null;
  submitted_by: string | null; author_actor_kind: string; created_by: string | null; scheduled_at: Date | null; effective_at: Date | null; superseded_at: Date | null;
  content_deleted_at: Date | null; created_at: Date;
}
const VCOLS = `id, lab_org_id, standard_id, version_no, version_label, status, based_on_version_id, scoring_scheme, proposed_change_type, change_summary,
  content_sha256, submitted_at, submitted_by, author_actor_kind, created_by, scheduled_at, effective_at, superseded_at, content_deleted_at, created_at`;
const toVersion = (r: VersionDb): StandardVersionRow => ({
  id: r.id, labOrgId: r.lab_org_id, standardId: r.standard_id, versionNo: r.version_no, versionLabel: r.version_label, status: r.status,
  basedOnVersionId: r.based_on_version_id, scoringScheme: r.scoring_scheme, proposedChangeType: r.proposed_change_type, changeSummary: r.change_summary,
  contentSha256: r.content_sha256, submittedAt: iso(r.submitted_at), submittedBy: r.submitted_by, authorActorKind: r.author_actor_kind, createdBy: r.created_by,
  scheduledAt: iso(r.scheduled_at), effectiveAt: iso(r.effective_at), supersededAt: iso(r.superseded_at), contentDeletedAt: iso(r.content_deleted_at), createdAt: isoReq(r.created_at),
});

export async function getStandardVersion(tx: DbTransaction, versionId: string): Promise<StandardVersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(`select ${VCOLS} from labs.standard_versions where id = $1`, [versionId]);
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function listVersions(tx: DbTransaction, standardId: string): Promise<StandardVersionRow[]> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(`select ${VCOLS} from labs.standard_versions where standard_id = $1 order by version_no desc`, [standardId]);
  return rows.map(toVersion);
}

export async function openVersionFor(tx: DbTransaction, standardId: string): Promise<StandardVersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(`select ${VCOLS} from labs.standard_versions where standard_id = $1 and status in ('draft','in_review')`, [standardId]);
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function insertVersion(
  tx: DbTransaction,
  v: { labOrgId: string; standardId: string; versionNo: number; versionLabel: string; basedOnVersionId: string | null; scoringScheme: unknown; authorActorKind: string },
): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`
    insert into labs.standard_versions (lab_org_id, standard_id, version_no, version_label, based_on_version_id, scoring_scheme, author_actor_kind)
    values (${v.labOrgId}, ${v.standardId}, ${v.versionNo}, ${v.versionLabel}, ${v.basedOnVersionId}, ${sql.json(v.scoringScheme as never)}, ${v.authorActorKind})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function maxVersion(tx: DbTransaction, standardId: string): Promise<{ versionNo: number; label: string | null }> {
  const rows = await sqlOf(tx)<{ version_no: number; version_label: string }[]>`select version_no, version_label from labs.standard_versions where standard_id = ${standardId} order by version_no desc limit 1`;
  return rows[0] ? { versionNo: rows[0].version_no, label: rows[0].version_label } : { versionNo: 0, label: null };
}

export async function setVersionScoring(tx: DbTransaction, versionId: string, scoringScheme: unknown): Promise<boolean> {
  const sql = sqlOf(tx);
  const rows = await sql`update labs.standard_versions set scoring_scheme = ${sql.json(scoringScheme as never)} where id = ${versionId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function submitVersion(tx: DbTransaction, versionId: string, contentSha256: string, changeType: ChangeType, changeSummary: string | null, submittedBy: string | null, versionLabel: string): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.standard_versions set status = 'in_review', content_sha256 = ${contentSha256}, proposed_change_type = ${changeType}, version_label = ${versionLabel},
           change_summary = ${changeSummary}, submitted_at = now(), submitted_by = ${submittedBy}
     where id = ${versionId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function returnVersionToDraft(tx: DbTransaction, versionId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_versions set status = 'draft', content_sha256 = null, submitted_at = null, submitted_by = null
                                where id = ${versionId} and status = 'in_review' returning id`;
  return rows.length === 1;
}

export async function scheduleVersion(tx: DbTransaction, versionId: string, effectiveAt: Instant): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_versions set status = 'scheduled', scheduled_at = now(), effective_at = ${effectiveAt}
                                where id = ${versionId} and status = 'in_review' returning id`;
  return rows.length === 1;
}

export async function makeVersionLive(tx: DbTransaction, versionId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_versions set status = 'live' where id = ${versionId} and status = 'scheduled' returning id`;
  return rows.length === 1;
}

export async function supersedeVersion(tx: DbTransaction, versionId: string, byVersionId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_versions set status = 'superseded', superseded_at = now(), superseded_by_version_id = ${byVersionId}
                                where id = ${versionId} and status = 'live' returning id`;
  return rows.length === 1;
}

export async function withdrawVersion(tx: DbTransaction, versionId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_versions set status = 'withdrawn' where id = ${versionId} and status = 'scheduled' returning id`;
  return rows.length === 1;
}

// clauses ---------------------------------------------------------------------------------------------------------
export interface ClauseRow {
  readonly id: string;
  readonly clauseKey: string;
  readonly number: string;
  readonly parentClauseId: string | null;
  readonly parentClauseKey: string | null;
  readonly kind: ClauseKind;
  readonly title: string;
  readonly body: unknown;
  readonly appliesToBriefTypes: string[];
  readonly sortOrder: number;
  readonly bodySha256: string;
  readonly changeMarker: 'unchanged' | 'added' | 'modified';
  readonly draftRevision: number;
}

export async function listClauses(tx: DbTransaction, versionId: string): Promise<ClauseRow[]> {
  const rows = await sqlOf(tx)<
    { id: string; clause_key: string; number: string; parent_clause_id: string | null; parent_key: string | null; kind: ClauseKind; title: string; body: unknown; applies_to_brief_types: string[]; sort_order: number; body_sha256: string; change_marker: ClauseRow['changeMarker']; draft_revision: number }[]
  >`select c.id, c.clause_key, c.number, c.parent_clause_id, p.clause_key as parent_key, c.kind, c.title, c.body, c.applies_to_brief_types, c.sort_order,
            c.body_sha256, c.change_marker, c.draft_revision
       from labs.standard_clauses c left join labs.standard_clauses p on p.id = c.parent_clause_id
      where c.standard_version_id = ${versionId} order by c.sort_order, c.number`;
  return rows.map((r) => ({
    id: r.id, clauseKey: r.clause_key, number: r.number, parentClauseId: r.parent_clause_id, parentClauseKey: r.parent_key, kind: r.kind, title: r.title, body: r.body,
    appliesToBriefTypes: r.applies_to_brief_types, sortOrder: r.sort_order, bodySha256: r.body_sha256, changeMarker: r.change_marker, draftRevision: r.draft_revision,
  }));
}

/** Copies the base version's clauses into a new draft (DraftStandardVersion), keeping keys, parents and hashes. */
export async function copyClauses(tx: DbTransaction, fromVersionId: string, toVersionId: string, labOrgId: string): Promise<void> {
  const sql = sqlOf(tx);
  await sql`
    insert into labs.standard_clauses (lab_org_id, standard_version_id, clause_key, number, kind, title, body, body_schema_version, applies_to_brief_types,
                                       sort_order, body_sha256, change_marker)
    select lab_org_id, ${toVersionId}, clause_key, number, kind, title, body, body_schema_version, applies_to_brief_types, sort_order, body_sha256, 'unchanged'
      from labs.standard_clauses where standard_version_id = ${fromVersionId} and lab_org_id = ${labOrgId}`;
  await sql`
    update labs.standard_clauses n set parent_clause_id = np.id
      from labs.standard_clauses o
      join labs.standard_clauses op on op.id = o.parent_clause_id
      join labs.standard_clauses np on np.standard_version_id = ${toVersionId} and np.clause_key = op.clause_key
     where o.standard_version_id = ${fromVersionId} and n.standard_version_id = ${toVersionId} and n.clause_key = o.clause_key`;
}

export async function upsertClause(
  tx: DbTransaction,
  c: { labOrgId: string; versionId: string; clauseKey: string; number: string; parentClauseKey: string | null; kind: ClauseKind; title: string; body: unknown; appliesToBriefTypes: readonly string[]; sortOrder: number; bodySha256: string; draftRevision: number | null },
): Promise<'inserted' | 'updated' | 'stale'> {
  const sql = sqlOf(tx);
  const existing = await sql<{ id: string; draft_revision: number }[]>`select id, draft_revision from labs.standard_clauses where standard_version_id = ${c.versionId} and clause_key = ${c.clauseKey} for update`;
  const parent = c.parentClauseKey === null ? null : ((await sql<{ id: string }[]>`select id from labs.standard_clauses where standard_version_id = ${c.versionId} and clause_key = ${c.parentClauseKey}`)[0]?.id ?? null);
  const row = existing[0];
  if (!row) {
    await sql`insert into labs.standard_clauses (lab_org_id, standard_version_id, clause_key, number, parent_clause_id, kind, title, body, applies_to_brief_types, sort_order, body_sha256)
              values (${c.labOrgId}, ${c.versionId}, ${c.clauseKey}, ${c.number}, ${parent}, ${c.kind}, ${c.title}, ${sql.json(c.body as never)},
                      ${c.appliesToBriefTypes as string[]}::text[], ${c.sortOrder}, ${c.bodySha256})`;
    return 'inserted';
  }
  if (c.draftRevision !== null && c.draftRevision !== row.draft_revision) return 'stale';
  await sql`update labs.standard_clauses set number = ${c.number}, parent_clause_id = ${parent}, kind = ${c.kind}, title = ${c.title}, body = ${sql.json(c.body as never)},
                   applies_to_brief_types = ${c.appliesToBriefTypes as string[]}::text[], sort_order = ${c.sortOrder}, body_sha256 = ${c.bodySha256},
                   draft_revision = draft_revision + 1
             where id = ${row.id}`;
  return 'updated';
}

export async function removeClause(tx: DbTransaction, versionId: string, clauseKey: string): Promise<boolean> {
  const sql = sqlOf(tx);
  await sql`update labs.standard_clauses set parent_clause_id = null where standard_version_id = ${versionId}
             and parent_clause_id = (select id from labs.standard_clauses where standard_version_id = ${versionId} and clause_key = ${clauseKey})`;
  const rows = await sql`delete from labs.standard_clauses where standard_version_id = ${versionId} and clause_key = ${clauseKey} returning id`;
  return rows.length === 1;
}

export async function reorderClauses(tx: DbTransaction, versionId: string, order: readonly { clauseKey: string; number: string; sortOrder: number }[]): Promise<number> {
  const sql = sqlOf(tx);
  // Two passes so the per-version unique `number` never collides mid-update.
  for (const o of order) await sql`update labs.standard_clauses set number = ${`~${o.sortOrder}`} where standard_version_id = ${versionId} and clause_key = ${o.clauseKey}`;
  let n = 0;
  for (const o of order) {
    const rows = await sql`update labs.standard_clauses set number = ${o.number}, sort_order = ${o.sortOrder}, draft_revision = draft_revision + 1
                            where standard_version_id = ${versionId} and clause_key = ${o.clauseKey} returning id`;
    n += rows.length;
  }
  return n;
}

export async function setChangeMarker(tx: DbTransaction, versionId: string, clauseKey: string, marker: string): Promise<void> {
  await sqlOf(tx)`update labs.standard_clauses set change_marker = ${marker} where standard_version_id = ${versionId} and clause_key = ${clauseKey} and change_marker <> ${marker}`;
}

// clause comments --------------------------------------------------------------------------------------------------
export async function insertClauseComment(
  tx: DbTransaction,
  c: { labOrgId: string; standardId: string; versionId: string; clauseKey: string | null; parentCommentId: string | null; kind: string; sourceLabIssueId: string | null; authorUserId: string | null; authorActorKind: string; body: string },
): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.standard_clause_comments (lab_org_id, standard_id, standard_version_id, clause_key, parent_comment_id, kind, source_lab_issue_id, author_user_id, author_actor_kind, body)
    values (${c.labOrgId}, ${c.standardId}, ${c.versionId}, ${c.clauseKey}, ${c.parentCommentId}, ${c.kind}, ${c.sourceLabIssueId}, ${c.authorUserId}, ${c.authorActorKind}, ${c.body})
    on conflict (source_lab_issue_id) where source_lab_issue_id is not null do nothing
    returning id`;
  return rows[0]?.id ?? null;
}

export async function listClauseComments(tx: DbTransaction, standardId: string): Promise<{ id: string; versionId: string; clauseKey: string | null; parentCommentId: string | null; kind: string; authorActorKind: string; body: string; resolvedAt: Instant | null; createdAt: Instant }[]> {
  const rows = await sqlOf(tx)<{ id: string; standard_version_id: string; clause_key: string | null; parent_comment_id: string | null; kind: string; author_actor_kind: string; body: string; resolved_at: Date | null; created_at: Date }[]>`
    select id, standard_version_id, clause_key, parent_comment_id, kind, author_actor_kind, body, resolved_at, created_at
      from labs.standard_clause_comments where standard_id = ${standardId} order by created_at`;
  return rows.map((r) => ({ id: r.id, versionId: r.standard_version_id, clauseKey: r.clause_key, parentCommentId: r.parent_comment_id, kind: r.kind, authorActorKind: r.author_actor_kind, body: r.body, resolvedAt: iso(r.resolved_at), createdAt: isoReq(r.created_at) }));
}

// approvals ----------------------------------------------------------------------------------------------------------
export async function listApprovals(tx: DbTransaction, versionId: string): Promise<{ approverUserId: string; approverSide: 'lab' | 'platform' | 'legal'; approverRole: string; decision: 'approved' | 'changes_requested'; contentSha256: string; recordedAt: Instant }[]> {
  const rows = await sqlOf(tx)<{ approver_user_id: string; approver_side: 'lab' | 'platform' | 'legal'; approver_role: string; decision: 'approved' | 'changes_requested'; content_sha256: string; recorded_at: Date }[]>`
    select approver_user_id, approver_side, approver_role, decision, content_sha256, recorded_at from labs.standard_version_approvals
     where standard_version_id = ${versionId} order by recorded_at`;
  return rows.map((r) => ({ approverUserId: r.approver_user_id, approverSide: r.approver_side, approverRole: r.approver_role, decision: r.decision, contentSha256: r.content_sha256, recordedAt: isoReq(r.recorded_at) }));
}

export async function insertApproval(tx: DbTransaction, a: { labOrgId: string; versionId: string; approverUserId: string; approverSide: string; approverRole: string; decision: string; contentSha256: string; recordedBy: string | null }): Promise<boolean> {
  const rows = await sqlOf(tx)`
    insert into labs.standard_version_approvals (lab_org_id, standard_version_id, approver_user_id, approver_side, approver_role, decision, content_sha256, recorded_by)
    values (${a.labOrgId}, ${a.versionId}, ${a.approverUserId}, ${a.approverSide}, ${a.approverRole}, ${a.decision}, ${a.contentSha256}, ${a.recordedBy})
    on conflict (standard_version_id, approver_user_id, content_sha256, decision) do nothing returning id`;
  return rows.length === 1;
}

// releases -----------------------------------------------------------------------------------------------------------
export interface ReleaseRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly standardId: string;
  readonly standardVersionId: string;
  readonly previousVersionId: string | null;
  readonly changeType: ChangeType;
  readonly reasonForPractitioners: string;
  readonly publishedAt: Instant;
  readonly effectiveAt: Instant;
  readonly graceEndsAt: Instant;
  readonly minGraceDaysApplied: number;
  readonly requiresRetraining: boolean;
  readonly refresherTrainingModuleId: string | null;
  readonly recalibrationRequested: boolean;
  readonly goldSetImpact: string;
  readonly affectedEngagementIds: string[];
  readonly inFlightBriefCount: number;
  readonly decisionRecordId: string;
  readonly slaClockId: string | null;
  readonly status: 'published' | 'effective' | 'withdrawn';
  readonly withdrawnAt: Instant | null;
  readonly withdrawalReason: string | null;
}

interface ReleaseDb {
  id: string; lab_org_id: string; standard_id: string; standard_version_id: string; previous_version_id: string | null; change_type: ChangeType; reason_for_practitioners: string;
  published_at: Date; effective_at: Date; grace_ends_at: Date; min_grace_days_applied: number; requires_retraining: boolean; refresher_training_module_id: string | null;
  recalibration_requested: boolean; gold_set_impact: string; affected_engagement_ids: string[]; in_flight_brief_count: number; decision_record_id: string;
  sla_clock_id: string | null; status: ReleaseRow['status']; withdrawn_at: Date | null; withdrawal_reason: string | null;
}
const RCOLS = `id, lab_org_id, standard_id, standard_version_id, previous_version_id, change_type, reason_for_practitioners, published_at, effective_at, grace_ends_at,
  min_grace_days_applied, requires_retraining, refresher_training_module_id, recalibration_requested, gold_set_impact, affected_engagement_ids::text[] as affected_engagement_ids,
  in_flight_brief_count, decision_record_id, sla_clock_id, status, withdrawn_at, withdrawal_reason`;
const toRelease = (r: ReleaseDb): ReleaseRow => ({
  id: r.id, labOrgId: r.lab_org_id, standardId: r.standard_id, standardVersionId: r.standard_version_id, previousVersionId: r.previous_version_id, changeType: r.change_type,
  reasonForPractitioners: r.reason_for_practitioners, publishedAt: isoReq(r.published_at), effectiveAt: isoReq(r.effective_at), graceEndsAt: isoReq(r.grace_ends_at),
  minGraceDaysApplied: r.min_grace_days_applied, requiresRetraining: r.requires_retraining, refresherTrainingModuleId: r.refresher_training_module_id,
  recalibrationRequested: r.recalibration_requested, goldSetImpact: r.gold_set_impact, affectedEngagementIds: r.affected_engagement_ids, inFlightBriefCount: r.in_flight_brief_count,
  decisionRecordId: r.decision_record_id, slaClockId: r.sla_clock_id, status: r.status, withdrawnAt: iso(r.withdrawn_at), withdrawalReason: r.withdrawal_reason,
});

export async function getRelease(tx: DbTransaction, releaseId: string): Promise<ReleaseRow | null> {
  const rows = await sqlOf(tx).unsafe<ReleaseDb[]>(`select ${RCOLS} from labs.standard_releases where id = $1`, [releaseId]);
  return rows[0] ? toRelease(rows[0]) : null;
}

export async function releaseForVersion(tx: DbTransaction, versionId: string): Promise<ReleaseRow | null> {
  const rows = await sqlOf(tx).unsafe<ReleaseDb[]>(`select ${RCOLS} from labs.standard_releases where standard_version_id = $1`, [versionId]);
  return rows[0] ? toRelease(rows[0]) : null;
}

export async function listReleases(tx: DbTransaction, standardId: string): Promise<ReleaseRow[]> {
  const rows = await sqlOf(tx).unsafe<ReleaseDb[]>(`select ${RCOLS} from labs.standard_releases where standard_id = $1 order by published_at desc`, [standardId]);
  return rows.map(toRelease);
}

export async function dueReleases(tx: DbTransaction, limit: number): Promise<{ id: string }[]> {
  return sqlOf(tx)<{ id: string }[]>`select id from labs.standard_releases where status = 'published' and effective_at <= now() order by effective_at limit ${limit}`;
}

export async function insertRelease(
  tx: DbTransaction,
  r: {
    id: string; slaClockId: string | null;
    labOrgId: string; standardId: string; standardVersionId: string; previousVersionId: string | null; changeType: ChangeType; reason: string; publishedAt: Instant;
    effectiveAt: Instant; graceEndsAt: Instant; minGraceParameterKey: string; minGraceDaysApplied: number; requiresRetraining: boolean; refresherTrainingModuleId: string | null;
    recalibrationRequested: boolean; goldSetImpact: string; affectedEngagementIds: readonly string[]; inFlightBriefCount: number; publishedByUserId: string;
    secondApproverUserId: string | null; legalApproverUserId: string | null; decisionRecordId: string;
  },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.standard_releases (id, sla_clock_id, lab_org_id, standard_id, standard_version_id, previous_version_id, change_type, reason_for_practitioners, published_at,
      effective_at, grace_ends_at, min_grace_parameter_key, min_grace_days_applied, requires_retraining, refresher_training_module_id, recalibration_requested,
      gold_set_impact, affected_engagement_ids, in_flight_brief_count, published_by_user_id, second_approver_user_id, legal_approver_user_id, decision_record_id)
    values (${r.id}, ${r.slaClockId}, ${r.labOrgId}, ${r.standardId}, ${r.standardVersionId}, ${r.previousVersionId}, ${r.changeType}, ${r.reason}, ${r.publishedAt}, ${r.effectiveAt},
      ${r.graceEndsAt}, ${r.minGraceParameterKey}, ${r.minGraceDaysApplied}, ${r.requiresRetraining}, ${r.refresherTrainingModuleId}, ${r.recalibrationRequested},
      ${r.goldSetImpact}, ${r.affectedEngagementIds as string[]}::uuid[], ${r.inFlightBriefCount}, ${r.publishedByUserId}, ${r.secondApproverUserId},
      ${r.legalApproverUserId}, ${r.decisionRecordId})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function markReleaseEffective(tx: DbTransaction, releaseId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_releases set status = 'effective' where id = ${releaseId} and status = 'published' and effective_at <= now() returning id`;
  return rows.length === 1;
}

export async function withdrawRelease(tx: DbTransaction, releaseId: string, reason: string, decisionRecordId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.standard_releases set status = 'withdrawn', withdrawn_at = now(), withdrawal_reason = ${reason},
                                withdrawal_decision_record_id = ${decisionRecordId} where id = ${releaseId} and status = 'published' returning id`;
  return rows.length === 1;
}

// training modules ---------------------------------------------------------------------------------------------------
export interface TrainingModuleRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly standardVersionId: string;
  readonly kind: 'onboarding' | 'refresher';
  readonly versionNo: number;
  readonly title: string;
  readonly lessons: unknown;
  readonly knowledgeCheck: unknown;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly capSeconds: number;
  readonly isRequired: boolean;
  readonly status: 'draft' | 'published' | 'retired';
  readonly contentSha256: string | null;
  readonly publishedAt: Instant | null;
}

interface TrainingDb {
  id: string; lab_org_id: string; standard_version_id: string; kind: TrainingModuleRow['kind']; version_no: number; title: string; lessons: unknown; knowledge_check: unknown;
  estimate_min_seconds: number; estimate_max_seconds: number; cap_seconds: number; is_required: boolean; status: TrainingModuleRow['status']; content_sha256: string | null; published_at: Date | null;
}
const toTraining = (r: TrainingDb): TrainingModuleRow => ({
  id: r.id, labOrgId: r.lab_org_id, standardVersionId: r.standard_version_id, kind: r.kind, versionNo: r.version_no, title: r.title, lessons: r.lessons, knowledgeCheck: r.knowledge_check,
  estimateMinSeconds: r.estimate_min_seconds, estimateMaxSeconds: r.estimate_max_seconds, capSeconds: r.cap_seconds, isRequired: r.is_required, status: r.status,
  contentSha256: r.content_sha256, publishedAt: iso(r.published_at),
});
const TCOLS = `id, lab_org_id, standard_version_id, kind, version_no, title, lessons, knowledge_check, estimate_min_seconds, estimate_max_seconds, cap_seconds, is_required, status, content_sha256, published_at`;

export async function getTrainingModule(tx: DbTransaction, moduleId: string): Promise<TrainingModuleRow | null> {
  const rows = await sqlOf(tx).unsafe<TrainingDb[]>(`select ${TCOLS} from labs.training_modules where id = $1`, [moduleId]);
  return rows[0] ? toTraining(rows[0]) : null;
}

export async function listTrainingModules(tx: DbTransaction, versionId: string): Promise<TrainingModuleRow[]> {
  const rows = await sqlOf(tx).unsafe<TrainingDb[]>(`select ${TCOLS} from labs.training_modules where standard_version_id = $1 order by kind, version_no desc`, [versionId]);
  return rows.map(toTraining);
}

export async function listTrainingForStandard(tx: DbTransaction, standardId: string): Promise<TrainingModuleRow[]> {
  const rows = await sqlOf(tx).unsafe<TrainingDb[]>(
    `select ${TCOLS.split(',').map((c) => `m.${c.trim()}`).join(', ')} from labs.training_modules m join labs.standard_versions v on v.id = m.standard_version_id
      where v.standard_id = $1 order by v.version_no desc, m.kind, m.version_no desc`,
    [standardId],
  );
  return rows.map(toTraining);
}

export async function insertTrainingModule(
  tx: DbTransaction,
  m: { labOrgId: string; standardVersionId: string; kind: string; title: string; lessons: unknown; knowledgeCheck: unknown; estimateMinSeconds: number; estimateMaxSeconds: number; capSeconds: number; isRequired: boolean },
): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`
    insert into labs.training_modules (lab_org_id, standard_version_id, kind, version_no, title, lessons, knowledge_check, estimate_min_seconds, estimate_max_seconds, cap_seconds, is_required)
    values (${m.labOrgId}, ${m.standardVersionId}, ${m.kind},
            (select coalesce(max(version_no), 0) + 1 from labs.training_modules where standard_version_id = ${m.standardVersionId} and kind = ${m.kind}),
            ${m.title}, ${sql.json(m.lessons as never)}, ${sql.json(m.knowledgeCheck as never)}, ${m.estimateMinSeconds}, ${m.estimateMaxSeconds}, ${m.capSeconds}, ${m.isRequired})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateTrainingDraft(tx: DbTransaction, moduleId: string, m: { title: string; lessons: unknown; knowledgeCheck: unknown; estimateMinSeconds: number; estimateMaxSeconds: number; capSeconds: number; isRequired: boolean }): Promise<boolean> {
  const sql = sqlOf(tx);
  const rows = await sql`update labs.training_modules set title = ${m.title}, lessons = ${sql.json(m.lessons as never)}, knowledge_check = ${sql.json(m.knowledgeCheck as never)},
      estimate_min_seconds = ${m.estimateMinSeconds}, estimate_max_seconds = ${m.estimateMaxSeconds}, cap_seconds = ${m.capSeconds}, is_required = ${m.isRequired}
     where id = ${moduleId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function publishTrainingModule(tx: DbTransaction, moduleId: string, contentSha256: string, by: string | null): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.training_modules set status = 'published', content_sha256 = ${contentSha256}, published_at = now(), published_by = ${by}
                                where id = ${moduleId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function retireTrainingModule(tx: DbTransaction, moduleId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.training_modules set status = 'retired', retired_at = now() where id = ${moduleId} and status = 'published' returning id`;
  return rows.length === 1;
}

/** Engagements governed by a Standard (impact panels, release notices, retirement guard). */
export async function engagementsUsingStandard(tx: DbTransaction, standardId: string): Promise<{ id: string; status: string; timeZone: string; title: string }[]> {
  return sqlOf(tx)<{ id: string; status: string; timeZone: string; title: string }[]>`
    select id, status, time_zone as "timeZone", title from labs.engagements where standard_id = ${standardId} order by created_at`;
}

/** A fresh v7 id from the database (used when a clock must name a subject before its row exists). */
export async function newId(tx: DbTransaction): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select app.uuid_v7() as id`;
  return (rows[0] as { id: string }).id;
}

/** The database's transaction time (release instants must satisfy checks against `now()`). */
export async function dbNow(tx: DbTransaction): Promise<Instant> {
  const rows = await sqlOf(tx)<{ now: Date }[]>`select now() as now`;
  return isoReq((rows[0] as { now: Date }).now);
}
