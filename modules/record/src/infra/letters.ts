/** SQL for reference-letter requests and letters (19 §2.2). */
import type { DbTransaction } from '@pantheons/kernel';
import type { Claim } from '../domain/letters';
import { day, iso, sql } from './sql';

export interface RequestRow {
  id: string;
  practitioner_id: string;
  field_id: string;
  purpose: 'job_application' | 'licensing_body' | 'academic' | 'general';
  addressee_text_sha256: string | null;
  covered_lineage_ids: string[];
  emphasis_text_sha256: string | null;
  note_to_signer_sha256: string | null;
  signer_user_id: string | null;
  signer_assigned_at: string | null;
  reassignment_count: number;
  status: 'unassigned' | 'with_signer' | 'drafting' | 'signed' | 'declined' | 'withdrawn';
  sign_by_on: string | null;
  decline_reason_code: string | null;
  decline_text_sha256: string | null;
  alternative_offered: string | null;
  decided_dr_id: string | null;
  created_at: string;
  lock_version: number;
}

const REQUEST_COLUMNS = `id, practitioner_id, field_id, purpose, addressee_text_sha256, covered_lineage_ids, emphasis_text_sha256, note_to_signer_sha256,
  signer_user_id, signer_assigned_at, reassignment_count, status, sign_by_on::text as sign_by_on, decline_reason_code, decline_text_sha256,
  alternative_offered, decided_dr_id, created_at, lock_version`;

function request(r: unknown): RequestRow {
  const row = r as RequestRow;
  return { ...row, signer_assigned_at: iso(row.signer_assigned_at), sign_by_on: day(row.sign_by_on), created_at: iso(row.created_at)! };
}

export async function findRequest(tx: DbTransaction, id: string): Promise<RequestRow | null> {
  const rows = await sql(tx).unsafe(`select ${REQUEST_COLUMNS} from record.reference_letter_requests where id = $1`, [id]);
  return rows[0] ? request(rows[0]) : null;
}

export async function listRequests(tx: DbTransaction, filter: { practitionerId?: string; signerUserId?: string; statuses?: readonly RequestRow['status'][] }): Promise<RequestRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${REQUEST_COLUMNS} from record.reference_letter_requests
      where ($1::uuid is null or practitioner_id = $1) and ($2::uuid is null or signer_user_id = $2)
        and ($3::text[] is null or status = any ($3::text[])) order by created_at desc limit 200`,
    [filter.practitionerId ?? null, filter.signerUserId ?? null, (filter.statuses as never) ?? null] as never[],
  );
  return rows.map(request);
}

export async function countOpenRequests(tx: DbTransaction, practitionerId: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from record.reference_letter_requests
      where practitioner_id = ${practitionerId} and status in ('unassigned','with_signer','drafting')`;
  return rows[0]!.n;
}

export async function signerLoads(tx: DbTransaction, userIds: readonly string[]): Promise<Map<string, number>> {
  const rows = await sql(tx)<{ user_id: string; n: number }[]>`select signer_user_id as user_id, count(*)::int as n from record.reference_letter_requests
      where signer_user_id = any (${userIds as string[]}::uuid[]) and status in ('with_signer','drafting') group by signer_user_id`;
  return new Map(rows.map((r) => [r.user_id, r.n]));
}

export async function insertRequest(
  w: DbTransaction,
  r: { id: string; practitionerId: string; fieldId: string; purpose: RequestRow['purpose']; addresseeSha: string | null; covered: readonly string[]; emphasisSha: string | null; noteSha: string | null },
): Promise<RequestRow> {
  const rows = await sql(w).unsafe(
    `insert into record.reference_letter_requests (id, practitioner_id, field_id, purpose, addressee_text_sha256, covered_lineage_ids,
       emphasis_text_sha256, note_to_signer_sha256) values ($1,$2,$3,$4,$5,$6::uuid[],$7,$8) returning ${REQUEST_COLUMNS}`,
    [r.id, r.practitionerId, r.fieldId, r.purpose, r.addresseeSha, r.covered as never, r.emphasisSha, r.noteSha] as never[],
  );
  return request(rows[0]);
}

export async function updateRequest(
  w: DbTransaction,
  id: string,
  from: readonly RequestRow['status'][],
  patch: Partial<{
    status: RequestRow['status'];
    signerUserId: string;
    signByOn: string;
    reassign: boolean;
    declineReasonCode: string;
    declineTextSha: string;
    alternative: string;
    decidedDrId: string;
  }>,
): Promise<RequestRow | null> {
  const rows = await sql(w).unsafe(
    `update record.reference_letter_requests set
        status = coalesce($3, status),
        signer_user_id = coalesce($4, signer_user_id),
        signer_assigned_at = case when $4::uuid is not null then now() else signer_assigned_at end,
        sign_by_on = coalesce($5::date, sign_by_on),
        reassignment_count = reassignment_count + case when $6 then 1 else 0 end,
        decline_reason_code = coalesce($7, decline_reason_code),
        decline_text_sha256 = coalesce($8, decline_text_sha256),
        alternative_offered = coalesce($9, alternative_offered),
        decided_dr_id = coalesce($10, decided_dr_id)
      where id = $1 and status = any ($2::text[]) returning ${REQUEST_COLUMNS}`,
    [id, from as never, patch.status ?? null, patch.signerUserId ?? null, patch.signByOn ?? null, patch.reassign ?? false, patch.declineReasonCode ?? null,
      patch.declineTextSha ?? null, patch.alternative ?? null, patch.decidedDrId ?? null] as never[],
  );
  return rows[0] ? request(rows[0]) : null;
}

/** Requests whose signer is past sign_by_on plus the grace (letter_signing_watch). */
export async function listOverdueRequests(tx: DbTransaction, beforeDay: string): Promise<RequestRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${REQUEST_COLUMNS} from record.reference_letter_requests where status in ('with_signer','drafting') and sign_by_on < $1::date`,
    [beforeDay],
  );
  return rows.map(request);
}

export interface LetterRow {
  id: string;
  request_id: string;
  status: 'draft' | 'signed';
  template_version: string;
  draft_body: string | null;
  claims: Claim[];
  body_sha256: string | null;
  signer_user_id: string | null;
  signer_role_label: string | null;
  signed_at: string | null;
  signed_dr_id: string | null;
  pdf_file_id: string | null;
  record_entry_lineage_id: string | null;
  lock_version: number;
}

const LETTER_COLUMNS = `id, request_id, status, template_version, draft_body, claims, body_sha256, signer_user_id, signer_role_label, signed_at,
  signed_dr_id, pdf_file_id, record_entry_lineage_id, lock_version`;

function letter(r: unknown): LetterRow {
  const row = r as LetterRow;
  return { ...row, signed_at: iso(row.signed_at) };
}

export async function findLetter(tx: DbTransaction, id: string): Promise<LetterRow | null> {
  const rows = await sql(tx).unsafe(`select ${LETTER_COLUMNS} from record.reference_letters where id = $1`, [id]);
  return rows[0] ? letter(rows[0]) : null;
}

export async function findLetterForRequest(tx: DbTransaction, requestId: string): Promise<LetterRow | null> {
  const rows = await sql(tx).unsafe(`select ${LETTER_COLUMNS} from record.reference_letters where request_id = $1`, [requestId]);
  return rows[0] ? letter(rows[0]) : null;
}

export async function listSignedLetters(tx: DbTransaction, practitionerId: string): Promise<(LetterRow & { practitioner_id: string; purpose: string })[]> {
  const rows = await sql(tx).unsafe(
    `select ${LETTER_COLUMNS.split(',').map((c) => `l.${c.trim()}`).join(', ')}, r.practitioner_id, r.purpose
       from record.reference_letters l join record.reference_letter_requests r on r.id = l.request_id
      where r.practitioner_id = $1 and l.status = 'signed' order by l.signed_at desc`,
    [practitionerId],
  );
  return rows.map((r) => ({ ...letter(r), practitioner_id: (r as unknown as { practitioner_id: string }).practitioner_id, purpose: (r as unknown as { purpose: string }).purpose }));
}

/** A fresh draft (request created, or reset on reassignment: no previous signer text carries over, 19 §3.7). */
export async function upsertDraft(w: DbTransaction, requestId: string, templateVersion: string, body: string, claims: readonly Claim[]): Promise<LetterRow> {
  const s = sql(w);
  const rows = await s.unsafe(
    `insert into record.reference_letters (request_id, status, template_version, draft_body, claims)
     values ($1, 'draft', $2, $3, $4::jsonb)
     on conflict (request_id) do update set template_version = excluded.template_version, draft_body = excluded.draft_body, claims = excluded.claims
       where record.reference_letters.status = 'draft'
     returning ${LETTER_COLUMNS}`,
    [requestId, templateVersion, body, JSON.stringify(claims)] as never[],
  );
  return letter(rows[0]);
}

export async function saveDraft(w: DbTransaction, id: string, lockVersion: number, body: string, claims: readonly Claim[]): Promise<boolean> {
  const rows = await sql(w).unsafe(
    `update record.reference_letters set draft_body = $3, claims = $4::jsonb where id = $1 and status = 'draft' and lock_version = $2 returning id`,
    [id, lockVersion, body, JSON.stringify(claims)] as never[],
  );
  return rows.length === 1;
}

export async function signLetter(
  w: DbTransaction,
  id: string,
  lockVersion: number,
  s: { bodySha: string; claims: readonly Claim[]; signerUserId: string; signerRoleLabel: string; typedSha: string; drId: string },
): Promise<LetterRow | null> {
  const rows = await sql(w).unsafe(
    `update record.reference_letters set status = 'signed', draft_body = null, body_sha256 = $3, claims = $4::jsonb, signer_user_id = $5,
        signer_role_label = $6, signature_typed_name_sha256 = $7, signed_at = now(), signed_dr_id = $8
      where id = $1 and status = 'draft' and lock_version = $2 returning ${LETTER_COLUMNS}`,
    [id, lockVersion, s.bodySha, JSON.stringify(s.claims), s.signerUserId, s.signerRoleLabel, s.typedSha, s.drId] as never[],
  );
  return rows[0] ? letter(rows[0]) : null;
}

export async function setLetterEntryLineage(w: DbTransaction, id: string, lineageId: string): Promise<void> {
  await sql(w)`update record.reference_letters set record_entry_lineage_id = ${lineageId} where id = ${id} and record_entry_lineage_id is null`;
}

export async function setLetterPdf(w: DbTransaction, id: string, fileId: string): Promise<void> {
  await sql(w)`update record.reference_letters set pdf_file_id = ${fileId} where id = ${id} and pdf_file_id is null`;
}

export async function deleteDraft(w: DbTransaction, requestId: string): Promise<void> {
  await sql(w)`delete from record.reference_letters where request_id = ${requestId} and status = 'draft'`;
}
