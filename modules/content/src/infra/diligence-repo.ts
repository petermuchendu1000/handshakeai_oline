/** SQL for the diligence library, document requests and press requests (23 §2.2, §3.7, §3.9, §3.10). */
import type { DbTransaction } from '@pantheons/kernel';
import { day, int, iso, isoRequired, sql, textArray } from './sql';

export interface DiligenceRow {
  id: string;
  seriesKey: string;
  category: string;
  title: string;
  versionLabel: string;
  documentOn: string | null;
  statusLine: string;
  accessMode: 'public' | 'signed_in_lab' | 'nda_request' | 'on_call';
  fileId: string | null;
  jurisdiction: string | null;
  ownerStaffId: string;
  expectedOn: string | null;
  status: 'pending' | 'current' | 'superseded' | 'withdrawn';
}

const DIL_COLS = `id, series_key, category, title, version_label, document_on, status_line, access_mode, file_id,
  jurisdiction, owner_staff_id, expected_on, status`;

const toDiligence = (r: Record<string, unknown>): DiligenceRow => ({
  id: String(r['id']), seriesKey: String(r['series_key']), category: String(r['category']), title: String(r['title']),
  versionLabel: String(r['version_label']), documentOn: day(r['document_on'] as Date | null),
  statusLine: String(r['status_line']), accessMode: r['access_mode'] as DiligenceRow['accessMode'],
  fileId: (r['file_id'] as string | null) ?? null, jurisdiction: (r['jurisdiction'] as string | null) ?? null,
  ownerStaffId: String(r['owner_staff_id']), expectedOn: day(r['expected_on'] as Date | null),
  status: r['status'] as DiligenceRow['status'],
});

export async function findDiligence(tx: DbTransaction, id: string): Promise<DiligenceRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(DIL_COLS)} from content.diligence_documents where id = ${id}`;
  return rows[0] ? toDiligence(rows[0]) : null;
}

export async function findDiligenceBySeriesAndLabel(tx: DbTransaction, seriesKey: string, versionLabel: string): Promise<DiligenceRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(DIL_COLS)} from content.diligence_documents where series_key = ${seriesKey} and version_label = ${versionLabel}`;
  return rows[0] ? toDiligence(rows[0]) : null;
}

export async function findCurrentInSeries(tx: DbTransaction, seriesKey: string): Promise<DiligenceRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(DIL_COLS)} from content.diligence_documents where series_key = ${seriesKey} and status = 'current'`;
  return rows[0] ? toDiligence(rows[0]) : null;
}

/** RLS decides what the caller sees: public rows for anyone, every non-public row for a lab member, all for staff. */
export async function listDiligence(tx: DbTransaction, f: { categories: readonly string[]; includePending: boolean }): Promise<DiligenceRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(DIL_COLS)} from content.diligence_documents
     where status in ('current', 'pending')
       and (${f.includePending} or status = 'current')
       and (cardinality(${[...f.categories] as string[]}::text[]) = 0 or category = any (${[...f.categories] as string[]}::text[]))
     order by category, series_key`;
  return rows.map(toDiligence);
}

export async function insertDiligence(w: DbTransaction, d: {
  seriesKey: string; category: string; title: string; versionLabel: string; documentOn: string | null;
  statusLine: string; accessMode: string; fileId: string | null; jurisdiction: string | null; ownerStaffId: string;
  expectedOn: string | null; status: 'pending' | 'current';
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.diligence_documents
      (series_key, category, title, version_label, document_on, status_line, access_mode, file_id, jurisdiction,
       owner_staff_id, expected_on, status)
    values (${d.seriesKey}, ${d.category}, ${d.title}, ${d.versionLabel}, ${d.documentOn}, ${d.statusLine},
            ${d.accessMode}, ${d.fileId}, ${d.jurisdiction}, ${d.ownerStaffId}, ${d.expectedOn}, ${d.status})
    returning id`;
  return rows[0]?.id as string;
}

export async function promotePendingToCurrent(w: DbTransaction, id: string, d: { fileId: string; documentOn: string | null; statusLine: string }): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.diligence_documents
       set status = 'current', file_id = ${d.fileId}, document_on = ${d.documentOn}, status_line = ${d.statusLine},
           expected_on = null
     where id = ${id} and status = 'pending'
    returning id`;
  return rows.length === 1;
}

export async function supersedeSeries(w: DbTransaction, seriesKey: string, keepId: string): Promise<void> {
  const s = sql(w);
  await s`update content.diligence_documents set status = 'superseded' where series_key = ${seriesKey} and id <> ${keepId} and status = 'current'`;
}

export async function withdrawDiligence(w: DbTransaction, id: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.diligence_documents set status = 'withdrawn' where id = ${id} and status in ('pending', 'current') returning id`;
  return rows.length === 1;
}

// --- Document requests ------------------------------------------------------------------------------------------

export interface DocumentRequestRow {
  id: string;
  ref: string;
  requesterKind: 'lab_member' | 'prospect';
  labOrgId: string | null;
  leadId: string | null;
  requesterUserId: string | null;
  organisationName: string | null;
  contactEmail: string | null;
  contactName: string | null;
  requestType: 'documents' | 'questionnaire' | 'diligence_call';
  questionnaireFileId: string | null;
  responseFileIds: string[];
  ndaStatus: 'not_required' | 'pending' | 'signed';
  ndaEnvelopeRef: string | null;
  status: 'submitted' | 'nda_pending' | 'in_progress' | 'fulfilled' | 'declined' | 'withdrawn';
  declineReason: string | null;
  assignedStaffId: string | null;
  dueAt: string;
  submittedAt: string;
  fulfilledAt: string | null;
}

const DRQ_COLS = `id, ref, requester_kind, lab_org_id, lead_id, requester_user_id, organisation_name, contact_email,
  contact_name, request_type, questionnaire_file_id, response_file_ids, nda_status, nda_envelope_ref, status,
  decline_reason, assigned_staff_id, due_at, submitted_at, fulfilled_at`;

const toRequest = (r: Record<string, unknown>): DocumentRequestRow => ({
  id: String(r['id']), ref: String(r['ref']), requesterKind: r['requester_kind'] as DocumentRequestRow['requesterKind'],
  labOrgId: (r['lab_org_id'] as string | null) ?? null, leadId: (r['lead_id'] as string | null) ?? null,
  requesterUserId: (r['requester_user_id'] as string | null) ?? null,
  organisationName: (r['organisation_name'] as string | null) ?? null,
  contactEmail: (r['contact_email'] as string | null) ?? null, contactName: (r['contact_name'] as string | null) ?? null,
  requestType: r['request_type'] as DocumentRequestRow['requestType'],
  questionnaireFileId: (r['questionnaire_file_id'] as string | null) ?? null,
  responseFileIds: textArray(r['response_file_ids']), ndaStatus: r['nda_status'] as DocumentRequestRow['ndaStatus'],
  ndaEnvelopeRef: (r['nda_envelope_ref'] as string | null) ?? null, status: r['status'] as DocumentRequestRow['status'],
  declineReason: (r['decline_reason'] as string | null) ?? null,
  assignedStaffId: (r['assigned_staff_id'] as string | null) ?? null, dueAt: isoRequired(r['due_at'] as Date),
  submittedAt: isoRequired(r['submitted_at'] as Date), fulfilledAt: iso(r['fulfilled_at'] as Date | null),
});

export async function findDocumentRequest(tx: DbTransaction, id: string): Promise<DocumentRequestRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(DRQ_COLS)} from content.document_requests where id = ${id}`;
  return rows[0] ? toRequest(rows[0]) : null;
}

export async function listDocumentRequestRows(tx: DbTransaction, f: { labOrgId: string | null; openOnly: boolean; limit: number }): Promise<DocumentRequestRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(DRQ_COLS)} from content.document_requests
     where (${f.labOrgId}::uuid is null or lab_org_id = ${f.labOrgId})
       and (${f.openOnly} = false or status in ('submitted', 'nda_pending', 'in_progress'))
     order by submitted_at desc
     limit ${f.limit}`;
  return rows.map(toRequest);
}

export async function insertDocumentRequest(w: DbTransaction, r: {
  ref: string; requesterKind: 'lab_member' | 'prospect'; labOrgId: string | null; leadId: string | null;
  requesterUserId: string | null; contactName: string | null; contactEmail: string | null;
  organisationName: string | null; requestType: string; questionnaireFileId: string | null; dueAt: string;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.document_requests
      (ref, requester_kind, lab_org_id, lead_id, requester_user_id, contact_name, contact_email, organisation_name,
       request_type, questionnaire_file_id, due_at, status)
    values (${r.ref}, ${r.requesterKind}, ${r.labOrgId}, ${r.leadId}, ${r.requesterUserId}, ${r.contactName},
            ${r.contactEmail}, ${r.organisationName}, ${r.requestType}, ${r.questionnaireFileId}, ${r.dueAt}, 'submitted')
    returning id`;
  return rows[0]?.id as string;
}

export async function insertRequestItems(w: DbTransaction, documentRequestId: string, diligenceDocumentIds: readonly string[]): Promise<number> {
  const s = sql(w);
  let n = 0;
  for (const id of diligenceDocumentIds) {
    const rows = await s<{ id: string }[]>`
      insert into content.document_request_items (document_request_id, diligence_document_id)
      values (${documentRequestId}, ${id})
      on conflict (document_request_id, diligence_document_id) do nothing
      returning id`;
    n += rows.length;
  }
  return n;
}

export async function listRequestItems(tx: DbTransaction, documentRequestId: string): Promise<{ id: string; diligenceDocumentId: string; releasedAt: string | null; accessMode: string; status: string; fileId: string | null; title: string }[]> {
  const s = sql(tx);
  const rows = await s<{ id: string; diligence_document_id: string; released_at: Date | null; access_mode: string; status: string; file_id: string | null; title: string }[]>`
    select i.id, i.diligence_document_id, i.released_at, d.access_mode, d.status, d.file_id, d.title
      from content.document_request_items i
      join content.diligence_documents d on d.id = i.diligence_document_id
     where i.document_request_id = ${documentRequestId}
     order by d.category, d.series_key`;
  return rows.map((r) => ({ id: r.id, diligenceDocumentId: r.diligence_document_id, releasedAt: iso(r.released_at), accessMode: r.access_mode, status: r.status, fileId: r.file_id, title: r.title }));
}

export async function countRequestItems(tx: DbTransaction, documentRequestId: string): Promise<{ items: number; released: number }> {
  const s = sql(tx);
  const rows = await s<{ items: string; released: string }[]>`
    select count(*)::text as items, count(released_at)::text as released
      from content.document_request_items where document_request_id = ${documentRequestId}`;
  return { items: int(rows[0]?.items ?? '0'), released: int(rows[0]?.released ?? '0') };
}

export async function setRequestStatus(w: DbTransaction, id: string, next: {
  status: DocumentRequestRow['status']; from: readonly DocumentRequestRow['status'][];
  ndaStatus?: DocumentRequestRow['ndaStatus']; ndaEnvelopeRef?: string | null; assignedStaffId?: string | null;
  declineReason?: string | null; fulfilled?: boolean; responseFileIds?: readonly string[];
}): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.document_requests
       set status = ${next.status},
           nda_status = coalesce(${next.ndaStatus ?? null}, nda_status),
           nda_envelope_ref = coalesce(${next.ndaEnvelopeRef ?? null}, nda_envelope_ref),
           assigned_staff_id = coalesce(${next.assignedStaffId ?? null}, assigned_staff_id),
           decline_reason = coalesce(${next.declineReason ?? null}, decline_reason),
           response_file_ids = case when ${next.responseFileIds === undefined} then response_file_ids
                                    else ${[...(next.responseFileIds ?? [])] as string[]}::uuid[] end,
           fulfilled_at = case when ${next.fulfilled === true} then now() else fulfilled_at end
     where id = ${id} and status = any (${[...next.from] as string[]}::text[])
    returning id`;
  return rows.length === 1;
}

export async function markItemReleased(w: DbTransaction, itemId: string): Promise<void> {
  const s = sql(w);
  await s`update content.document_request_items set released_at = now() where id = ${itemId} and released_at is null`;
}

export async function listOverdueRequests(tx: DbTransaction, nowIso: string, limit: number): Promise<DocumentRequestRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(DRQ_COLS)} from content.document_requests
     where status in ('submitted', 'nda_pending', 'in_progress') and due_at < ${nowIso}
     order by due_at
     limit ${limit}`;
  return rows.map(toRequest);
}

export async function countRequests(tx: DbTransaction, nowIso: string): Promise<{ open: number; overdue: number }> {
  const s = sql(tx);
  const rows = await s<{ open: string; overdue: string }[]>`
    select count(*) filter (where status in ('submitted','nda_pending','in_progress'))::text as open,
           count(*) filter (where status in ('submitted','nda_pending','in_progress') and due_at < ${nowIso})::text as overdue
      from content.document_requests`;
  return { open: int(rows[0]?.open ?? '0'), overdue: int(rows[0]?.overdue ?? '0') };
}

export async function findRequestByEnvelope(tx: DbTransaction, envelopeRef: string): Promise<DocumentRequestRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(DRQ_COLS)} from content.document_requests where nda_envelope_ref = ${envelopeRef}`;
  return rows[0] ? toRequest(rows[0]) : null;
}

// --- Press requests ---------------------------------------------------------------------------------------------

export interface PressRequestRow {
  id: string;
  ref: string;
  requestKind: 'press_desk' | 'open_door';
  outlet: string;
  beat: string | null;
  topic: string;
  fieldId: string | null;
  deadlineOn: string | null;
  status: 'submitted' | 'acknowledged' | 'matching' | 'forwarded' | 'closed' | 'declined';
  ackDueAt: string;
  forwardedCount: number;
  createdAt: string;
}

const PRQ_COLS = `id, ref, request_kind, outlet, beat, topic, field_id, deadline_on, status, ack_due_at,
  forwarded_count, created_at`;

const toPress = (r: Record<string, unknown>): PressRequestRow => ({
  id: String(r['id']), ref: String(r['ref']), requestKind: r['request_kind'] as PressRequestRow['requestKind'],
  outlet: String(r['outlet']), beat: (r['beat'] as string | null) ?? null, topic: String(r['topic']),
  fieldId: (r['field_id'] as string | null) ?? null, deadlineOn: day(r['deadline_on'] as Date | null),
  status: r['status'] as PressRequestRow['status'], ackDueAt: isoRequired(r['ack_due_at'] as Date),
  forwardedCount: int(r['forwarded_count']), createdAt: isoRequired(r['created_at'] as Date),
});

export async function findPressRequest(tx: DbTransaction, id: string): Promise<PressRequestRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(PRQ_COLS)} from content.press_requests where id = ${id}`;
  return rows[0] ? toPress(rows[0]) : null;
}

export async function listPressRequestRows(tx: DbTransaction, f: { openOnly: boolean; limit: number }): Promise<PressRequestRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(PRQ_COLS)} from content.press_requests
     where (${f.openOnly} = false or status in ('submitted', 'acknowledged', 'matching', 'forwarded'))
     order by created_at desc
     limit ${f.limit}`;
  return rows.map(toPress);
}

export async function insertPressRequest(w: DbTransaction, p: {
  ref: string; requestKind: 'press_desk' | 'open_door'; name: string; outlet: string; beat: string | null;
  email: string; topic: string; fieldId: string | null; deadlineOn: string | null; ackDueAt: string;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.press_requests (ref, request_kind, name, outlet, beat, email, topic, field_id, deadline_on, ack_due_at, status)
    values (${p.ref}, ${p.requestKind}, ${p.name}, ${p.outlet}, ${p.beat}, ${p.email}, ${p.topic}, ${p.fieldId},
            ${p.deadlineOn}, ${p.ackDueAt}, 'submitted')
    returning id`;
  return rows[0]?.id as string;
}

export async function setPressStatus(w: DbTransaction, id: string, next: {
  status: PressRequestRow['status']; from: readonly PressRequestRow['status'][]; assignedStaffId?: string | null;
  declineReason?: string | null; forwardedCount?: number;
}): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.press_requests
       set status = ${next.status},
           assigned_staff_id = coalesce(${next.assignedStaffId ?? null}, assigned_staff_id),
           decline_reason = coalesce(${next.declineReason ?? null}, decline_reason),
           forwarded_count = coalesce(${next.forwardedCount ?? null}, forwarded_count),
           acknowledged_at = case when ${next.status} = 'acknowledged' then now() else acknowledged_at end,
           forwarded_at = case when ${next.status} = 'forwarded' then now() else forwarded_at end,
           closed_at = case when ${next.status} in ('closed', 'declined') then now() else closed_at end
     where id = ${id} and status = any (${[...next.from] as string[]}::text[])
    returning id`;
  return rows.length === 1;
}

export async function listUnacknowledgedPress(tx: DbTransaction, nowIso: string, limit: number): Promise<PressRequestRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(PRQ_COLS)} from content.press_requests
     where status = 'submitted' and ack_due_at < ${nowIso}
     order by ack_due_at
     limit ${limit}`;
  return rows.map(toPress);
}

export async function countUnacknowledgedPress(tx: DbTransaction, nowIso: string): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ n: string }[]>`
    select count(*)::text as n from content.press_requests where status = 'submitted' and ack_due_at < ${nowIso}`;
  return int(rows[0]?.n ?? '0');
}
