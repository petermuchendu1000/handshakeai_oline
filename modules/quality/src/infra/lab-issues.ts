/**
 * Lab issues, their items and messages (16 §2.2, §3.13, §4.11). The lab never sees `routed_practitioner_id` or
 * owner identities; queries project roles only.
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface LabIssueRow {
  id: string; ref: string; labOrgId: string; projectId: string; category: string; title: string; description: string; linkedClauseId: string | null;
  isAboutOnePractitioner: boolean; ownerKind: 'referee' | 'delivery_lead' | 'standards_author'; ownerPractitionerId: string | null; ownerUserId: string | null;
  status: string; resolutionType: string | null; resolutionNote: string | null; itemCount: number; createdAt: string; firstResponseDueAt: string | null;
  firstRespondedAt: string | null; resolvedAt: string | null; raisedByUserId: string | null;
}

const COLUMNS = `l.id, l.ref, l.lab_org_id as "labOrgId", l.project_id as "projectId", l.category, l.title, l.description, l.linked_clause_id as "linkedClauseId",
  l.is_about_one_practitioner as "isAboutOnePractitioner", l.owner_kind as "ownerKind", l.owner_practitioner_id as "ownerPractitionerId",
  l.owner_user_id as "ownerUserId", l.status, l.resolution_type as "resolutionType", l.resolution_note as "resolutionNote",
  (select count(*)::int from quality.lab_issue_items i where i.lab_issue_id = l.id) as "itemCount", l.created_at as "createdAt",
  l.first_response_due_at as "firstResponseDueAt", l.first_responded_at as "firstRespondedAt", l.resolved_at as "resolvedAt", l.raised_by_user_id as "raisedByUserId"`;

const map = (r: LabIssueRow): LabIssueRow => ({ ...r, createdAt: iso(r.createdAt) as string, firstResponseDueAt: iso(r.firstResponseDueAt), firstRespondedAt: iso(r.firstRespondedAt), resolvedAt: iso(r.resolvedAt) });

export async function labIssueById(tx: DbTransaction, id: string): Promise<LabIssueRow | null> {
  const rows = await q(tx).unsafe<LabIssueRow[]>(`select ${COLUMNS} from quality.lab_issues l where l.id = $1`, [id]);
  return rows[0] ? map(rows[0]) : null;
}

export async function labIssues(tx: DbTransaction, projectId: string | null): Promise<LabIssueRow[]> {
  const rows = await q(tx).unsafe<LabIssueRow[]>(`select ${COLUMNS} from quality.lab_issues l where ($1::uuid is null or l.project_id = $1::uuid) order by l.created_at desc limit 200`, [projectId]);
  return rows.map(map);
}

export async function insertLabIssue(sql: Sql, l: { labOrgId: string; projectId: string; category: string; title: string; description: string; linkedClauseId: string | null; isAboutOnePractitioner: boolean; routedPractitionerId: string | null; ownerKind: string; ownerPractitionerId: string | null; ownerUserId: string | null; raisedByUserId: string | null; originModule: string | null; originRef: string | null; firstResponseDueAt: string | null; itemIds: readonly string[] }): Promise<{ id: string; ref: string }> {
  const rows = await sql<{ id: string; ref: string }[]>`
    insert into quality.lab_issues (lab_org_id, project_id, category, title, description, linked_clause_id, is_about_one_practitioner, routed_practitioner_id,
      owner_kind, owner_practitioner_id, owner_user_id, raised_by_user_id, origin_module, origin_ref, first_response_due_at)
    values (${l.labOrgId}, ${l.projectId}, ${l.category}, ${l.title}, ${l.description}, ${l.linkedClauseId}, ${l.isAboutOnePractitioner}, ${l.routedPractitionerId},
      ${l.ownerKind}, ${l.ownerPractitionerId}, ${l.ownerUserId}, ${l.raisedByUserId}, ${l.originModule}, ${l.originRef}, ${l.firstResponseDueAt})
    returning id, ref`;
  const row = rows[0] as { id: string; ref: string };
  for (const itemId of new Set(l.itemIds)) {
    await sql`insert into quality.lab_issue_items (lab_org_id, lab_issue_id, item_id) values (${l.labOrgId}, ${row.id}, ${itemId}) on conflict do nothing`;
  }
  return row;
}

export async function setLabIssueStatus(sql: Sql, id: string, from: readonly string[], to: string, extra: { firstRespondedAt?: string; resolutionType?: string; resolutionNote?: string | null; resolutionStandardVersionId?: string | null; reworkedItemCount?: number | null; resolvedAt?: string; reopen?: boolean } = {}): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.lab_issues set status = ${to},
      first_responded_at = coalesce(first_responded_at, ${extra.firstRespondedAt ?? null}::timestamptz),
      resolution_type = case when ${extra.reopen ?? false} then null else coalesce(${extra.resolutionType ?? null}, resolution_type) end,
      resolution_note = case when ${extra.reopen ?? false} then null else coalesce(${extra.resolutionNote ?? null}, resolution_note) end,
      resolution_standard_version_id = case when ${extra.reopen ?? false} then null else coalesce(${extra.resolutionStandardVersionId ?? null}::uuid, resolution_standard_version_id) end,
      reworked_item_count = case when ${extra.reopen ?? false} then null else coalesce(${extra.reworkedItemCount ?? null}::int, reworked_item_count) end,
      resolved_at = case when ${extra.reopen ?? false} then null else coalesce(${extra.resolvedAt ?? null}::timestamptz, resolved_at) end
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export async function insertLabIssueMessage(sql: Sql, m: { labOrgId: string; labIssueId: string; authorKind: string; authorUserId: string | null; visibility: string; bodySha256: string }): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.lab_issue_messages (lab_org_id, lab_issue_id, author_kind, author_user_id, visibility, body_sha256)
    values (${m.labOrgId}, ${m.labIssueId}, ${m.authorKind}, ${m.authorUserId}, ${m.visibility}, ${m.bodySha256}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function labIssueMessages(tx: DbTransaction, labIssueId: string): Promise<{ authorKind: string; visibility: string; body: string | null; recordedAt: string }[]> {
  const rows = await q(tx)<{ authorKind: string; visibility: string; body: string | null; recordedAt: string }[]>`
    select m.author_kind as "authorKind", m.visibility, t.body, m.recorded_at as "recordedAt"
      from quality.lab_issue_messages m left join quality.quality_texts t on t.text_sha256 = m.body_sha256
     where m.lab_issue_id = ${labIssueId} order by m.recorded_at`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string, body: r.body === '' ? null : r.body }));
}

export async function labIssueItemIds(tx: DbTransaction, labIssueId: string): Promise<string[]> {
  const rows = await q(tx)<{ item_id: string }[]>`select item_id from quality.lab_issue_items where lab_issue_id = ${labIssueId} order by recorded_at`;
  return rows.map((r) => r.item_id);
}

export async function overdueLabIssues(tx: DbTransaction, nowIso: string): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`select id from quality.lab_issues where status = 'open' and first_responded_at is null and first_response_due_at < ${nowIso}`;
  return rows.map((r) => r.id);
}
