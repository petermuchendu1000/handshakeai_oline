/** SQL for the legal hub (23 §2.2): documents, immutable versions, acceptances. One function per statement. */
import type { DbTransaction } from '@pantheons/kernel';
import { dayRequired, int, iso, isoRequired, jsonArray, sql } from './sql';

export interface LegalDocumentRow {
  id: string;
  key: string;
  pageId: string;
  route: string;
  audience: 'everyone' | 'practitioners' | 'labs';
  hubGroup: 'everyone' | 'practitioners' | 'labs' | 'security';
  /** Null until Legal assigns an owner: the registry row exists before any staff member does (B5 forward fix). */
  ownerStaffId: string | null;
  currentVersionId: string | null;
  pendingVersionId: string | null;
}

export interface LegalVersionRow {
  id: string;
  legalDocumentId: string;
  versionNo: number;
  versionLabel: string;
  effectiveOn: string;
  publishedAt: string;
  isMaterial: boolean;
  nonMaterialReason: string | null;
  plainSummary: string[];
  changeSummary: string;
  sourceSha256: string;
  gitCommitSha: string;
  pdfFileId: string | null;
  docxFileId: string | null;
  approvedByStaffId: string;
  decisionRecordId: string | null;
  status: 'scheduled' | 'in_force' | 'superseded' | 'withdrawn';
  supersededAt: string | null;
}

const DOC_COLS = 'id, key, page_id, route, audience, hub_group, owner_staff_id, current_version_id, pending_version_id';
const VER_COL_NAMES = [
  'id', 'legal_document_id', 'version_no', 'version_label', 'effective_on', 'published_at', 'is_material',
  'non_material_reason', 'plain_summary', 'change_summary', 'source_sha256', 'git_commit_sha', 'pdf_file_id',
  'docx_file_id', 'approved_by_staff_id', 'decision_record_id', 'status', 'superseded_at',
] as const;
const VER_COLS = VER_COL_NAMES.join(', ');
const VER_COLS_V = VER_COL_NAMES.map((c) => `v.${c}`).join(', ');

type RawDoc = { id: string; key: string; page_id: string; route: string; audience: LegalDocumentRow['audience']; hub_group: LegalDocumentRow['hubGroup']; owner_staff_id: string | null; current_version_id: string | null; pending_version_id: string | null };
type RawVer = { id: string; legal_document_id: string; version_no: number; version_label: string; effective_on: Date; published_at: Date; is_material: boolean; non_material_reason: string | null; plain_summary: unknown; change_summary: string; source_sha256: string; git_commit_sha: string; pdf_file_id: string | null; docx_file_id: string | null; approved_by_staff_id: string; decision_record_id: string | null; status: LegalVersionRow['status']; superseded_at: Date | null };

const toDoc = (r: RawDoc): LegalDocumentRow => ({
  id: r.id, key: r.key, pageId: r.page_id, route: r.route, audience: r.audience, hubGroup: r.hub_group,
  ownerStaffId: r.owner_staff_id, currentVersionId: r.current_version_id, pendingVersionId: r.pending_version_id,
});

const toVer = (r: RawVer): LegalVersionRow => ({
  id: r.id, legalDocumentId: r.legal_document_id, versionNo: int(r.version_no), versionLabel: r.version_label,
  effectiveOn: dayRequired(r.effective_on), publishedAt: isoRequired(r.published_at), isMaterial: r.is_material,
  nonMaterialReason: r.non_material_reason, plainSummary: jsonArray(r.plain_summary).map((b) => String(b)),
  changeSummary: r.change_summary, sourceSha256: r.source_sha256, gitCommitSha: r.git_commit_sha,
  pdfFileId: r.pdf_file_id, docxFileId: r.docx_file_id, approvedByStaffId: r.approved_by_staff_id,
  decisionRecordId: r.decision_record_id, status: r.status, supersededAt: iso(r.superseded_at),
});

export async function findLegalDocumentByKey(tx: DbTransaction, key: string): Promise<LegalDocumentRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(DOC_COLS)} from content.legal_documents where key = ${key}`;
  return rows[0] ? toDoc(rows[0]) : null;
}

export async function findLegalDocumentById(tx: DbTransaction, id: string): Promise<LegalDocumentRow | null> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(DOC_COLS)} from content.legal_documents where id = ${id}`;
  return rows[0] ? toDoc(rows[0]) : null;
}

export async function listLegalDocuments(tx: DbTransaction): Promise<LegalDocumentRow[]> {
  const s = sql(tx);
  const rows = await s<RawDoc[]>`select ${s.unsafe(DOC_COLS)} from content.legal_documents order by hub_group, page_id`;
  return rows.map(toDoc);
}

export async function findLegalVersionById(tx: DbTransaction, id: string): Promise<LegalVersionRow | null> {
  const s = sql(tx);
  const rows = await s<RawVer[]>`select ${s.unsafe(VER_COLS)} from content.legal_document_versions where id = ${id}`;
  return rows[0] ? toVer(rows[0]) : null;
}

export async function findLegalVersionByLabel(tx: DbTransaction, legalDocumentId: string, versionLabel: string): Promise<LegalVersionRow | null> {
  const s = sql(tx);
  const rows = await s<RawVer[]>`
    select ${s.unsafe(VER_COLS)} from content.legal_document_versions
     where legal_document_id = ${legalDocumentId} and version_label = ${versionLabel}`;
  return rows[0] ? toVer(rows[0]) : null;
}

export async function findLegalVersionByKeyAndLabel(tx: DbTransaction, documentKey: string, versionLabel: string): Promise<LegalVersionRow | null> {
  const s = sql(tx);
  const rows = await s<RawVer[]>`
    select ${s.unsafe(VER_COLS_V)}
      from content.legal_document_versions v
      join content.legal_documents d on d.id = v.legal_document_id
     where d.key = ${documentKey} and v.version_label = ${versionLabel}`;
  return rows[0] ? toVer(rows[0]) : null;
}

/** Latest versions of one document, newest first (the S-13 change strip takes the first three). */
export async function listLegalVersions(tx: DbTransaction, legalDocumentId: string, limit: number): Promise<LegalVersionRow[]> {
  const s = sql(tx);
  const rows = await s<RawVer[]>`
    select ${s.unsafe(VER_COLS)} from content.legal_document_versions
     where legal_document_id = ${legalDocumentId}
     order by version_no desc
     limit ${limit}`;
  return rows.map(toVer);
}

export async function nextLegalVersionNo(tx: DbTransaction, legalDocumentId: string): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ next: number }[]>`
    select coalesce(max(version_no), 0) + 1 as next from content.legal_document_versions where legal_document_id = ${legalDocumentId}`;
  return int(rows[0]?.next ?? 1);
}

export async function insertLegalVersion(w: DbTransaction, v: {
  legalDocumentId: string; versionNo: number; versionLabel: string; effectiveOn: string; isMaterial: boolean;
  nonMaterialReason: string | null; plainSummary: readonly string[]; changeSummary: string; sourceSha256: string;
  gitCommitSha: string; approvedByStaffId: string; decisionRecordId: string | null; status: 'scheduled' | 'in_force';
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.legal_document_versions
      (legal_document_id, version_no, version_label, effective_on, published_at, is_material, non_material_reason,
       plain_summary, change_summary, source_sha256, git_commit_sha, approved_by_staff_id, decision_record_id, status)
    values (${v.legalDocumentId}, ${v.versionNo}, ${v.versionLabel}, ${v.effectiveOn}, now(), ${v.isMaterial},
            ${v.nonMaterialReason}, ${s.json([...v.plainSummary] as never)}, ${v.changeSummary}, ${v.sourceSha256},
            ${v.gitCommitSha}, ${v.approvedByStaffId}, ${v.decisionRecordId}, ${v.status})
    returning id`;
  return rows[0]?.id as string;
}

export async function setLegalPointers(w: DbTransaction, legalDocumentId: string, pointers: { currentVersionId?: string | null; pendingVersionId?: string | null }): Promise<void> {
  const s = sql(w);
  if (pointers.currentVersionId !== undefined && pointers.pendingVersionId !== undefined) {
    await s`update content.legal_documents set current_version_id = ${pointers.currentVersionId}, pending_version_id = ${pointers.pendingVersionId} where id = ${legalDocumentId}`;
    return;
  }
  if (pointers.currentVersionId !== undefined) {
    await s`update content.legal_documents set current_version_id = ${pointers.currentVersionId} where id = ${legalDocumentId}`;
    return;
  }
  if (pointers.pendingVersionId !== undefined) {
    await s`update content.legal_documents set pending_version_id = ${pointers.pendingVersionId} where id = ${legalDocumentId}`;
  }
}

export async function setLegalVersionStatus(w: DbTransaction, versionId: string, status: 'in_force' | 'superseded' | 'withdrawn'): Promise<boolean> {
  const s = sql(w);
  const rows = status === 'superseded'
    ? await s<{ id: string }[]>`update content.legal_document_versions set status = 'superseded', superseded_at = now() where id = ${versionId} returning id`
    : await s<{ id: string }[]>`update content.legal_document_versions set status = ${status} where id = ${versionId} returning id`;
  return rows.length === 1;
}

export async function attachLegalRenderings(w: DbTransaction, versionId: string, files: { pdfFileId: string | null; docxFileId: string | null }): Promise<void> {
  const s = sql(w);
  await s`
    update content.legal_document_versions
       set pdf_file_id = coalesce(${files.pdfFileId}, pdf_file_id), docx_file_id = coalesce(${files.docxFileId}, docx_file_id)
     where id = ${versionId}`;
}

/** Versions whose `effective_on` has arrived (the `content.legal_effective` job, §7). */
export async function listScheduledDue(tx: DbTransaction, today: string, limit: number): Promise<LegalVersionRow[]> {
  const s = sql(tx);
  const rows = await s<RawVer[]>`
    select ${s.unsafe(VER_COLS)} from content.legal_document_versions
     where status = 'scheduled' and effective_on <= ${today}
     order by effective_on
     limit ${limit}`;
  return rows.map(toVer);
}

// --- Acceptances ------------------------------------------------------------------------------------------------

export interface AcceptanceRow { id: string; userId: string; legalDocumentVersionId: string; context: string; pageId: string; acceptedAt: string }

export async function insertAcceptance(w: DbTransaction, a: { userId: string; legalDocumentVersionId: string; context: string; pageId: string; textSha256: string }): Promise<{ id: string; created: boolean }> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.legal_acceptances (user_id, legal_document_version_id, context, page_id, text_sha256)
    values (${a.userId}, ${a.legalDocumentVersionId}, ${a.context}, ${a.pageId}, ${a.textSha256})
    on conflict (user_id, legal_document_version_id, context) do nothing
    returning id`;
  if (rows[0]) return { id: rows[0].id, created: true };
  const existing = await s<{ id: string }[]>`
    select id from content.legal_acceptances
     where user_id = ${a.userId} and legal_document_version_id = ${a.legalDocumentVersionId} and context = ${a.context}`;
  return { id: existing[0]?.id as string, created: false };
}

/** The signed-in person's acceptances, newest first (the "You accepted v3.2" line and E-15's prompt list). */
export async function listOwnAcceptances(tx: DbTransaction, userId: string): Promise<{ documentKey: string; versionId: string; versionLabel: string; context: string; acceptedAt: string }[]> {
  const s = sql(tx);
  const rows = await s<{ document_key: string; version_id: string; version_label: string; context: string; accepted_at: Date }[]>`
    select d.key as document_key, v.id as version_id, v.version_label, a.context, a.accepted_at
      from content.legal_acceptances a
      join content.legal_document_versions v on v.id = a.legal_document_version_id
      join content.legal_documents d on d.id = v.legal_document_id
     where a.user_id = ${userId}
     order by a.accepted_at desc`;
  return rows.map((r) => ({ documentKey: r.document_key, versionId: r.version_id, versionLabel: r.version_label, context: r.context, acceptedAt: isoRequired(r.accepted_at) }));
}

export async function countAcceptances(tx: DbTransaction, versionId: string): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ n: string }[]>`select count(*)::text as n from content.legal_acceptances where legal_document_version_id = ${versionId}`;
  return Number(rows[0]?.n ?? '0');
}
