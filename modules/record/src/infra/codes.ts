/** SQL for verify codes and their signatures (19 §2.2 verify_codes, verify_code_signatures). */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, sql } from './sql';

export interface CodeRow {
  id: string;
  code: string;
  practitioner_id: string;
  target_type: 'record_entry' | 'reference_letter' | 'record_snapshot';
  target_id: string;
  lineage_id: string | null;
  status: 'valid' | 'revoked' | 'superseded';
  revoked_reason: string | null;
  superseded_by_id: string | null;
  status_changed_at: string | null;
  issued_at: string;
  signing_key_ref: string;
  payload_sha256: string;
  payload_text_sha256: string | null;
  signature: Buffer;
  fingerprint: string;
  valid_at_issue_only: boolean;
}

const CODE_COLUMNS = `id, code, practitioner_id, target_type, target_id, lineage_id, status, revoked_reason, superseded_by_id, status_changed_at,
  issued_at, signing_key_ref, payload_sha256, payload_text_sha256, signature, fingerprint, valid_at_issue_only`;

function code(r: unknown): CodeRow {
  const row = r as CodeRow;
  return { ...row, issued_at: iso(row.issued_at)!, status_changed_at: iso(row.status_changed_at) };
}

export async function findCodeForTarget(tx: DbTransaction, targetType: CodeRow['target_type'], targetId: string): Promise<CodeRow | null> {
  const rows = await sql(tx).unsafe(`select ${CODE_COLUMNS} from record.verify_codes where target_type = $1 and target_id = $2`, [targetType, targetId]);
  return rows[0] ? code(rows[0]) : null;
}

export async function findCodeById(tx: DbTransaction, id: string): Promise<CodeRow | null> {
  const rows = await sql(tx).unsafe(`select ${CODE_COLUMNS} from record.verify_codes where id = $1`, [id]);
  return rows[0] ? code(rows[0]) : null;
}

export async function codeExists(tx: DbTransaction, stored: string): Promise<boolean> {
  const rows = await sql(tx)`select 1 from record.verify_codes where code = ${stored}`;
  return rows.length > 0;
}

export async function listCodesForPractitioner(tx: DbTransaction, practitionerId: string): Promise<CodeRow[]> {
  const rows = await sql(tx).unsafe(`select ${CODE_COLUMNS} from record.verify_codes where practitioner_id = $1 order by issued_at`, [practitionerId]);
  return rows.map(code);
}

export async function insertCode(
  w: DbTransaction,
  c: {
    code: string;
    practitionerId: string;
    targetType: CodeRow['target_type'];
    targetId: string;
    lineageId: string | null;
    signingKeyRef: string;
    payloadSha256: string;
    payloadTextSha256: string;
    signature: Uint8Array;
    fingerprint: string;
    issuedAt: string;
  },
): Promise<CodeRow> {
  const rows = await sql(w).unsafe(
    `insert into record.verify_codes (code, practitioner_id, target_type, target_id, lineage_id, signing_key_ref, payload_sha256,
       payload_text_sha256, signature, fingerprint, issued_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${CODE_COLUMNS}`,
    [c.code, c.practitionerId, c.targetType, c.targetId, c.lineageId, c.signingKeyRef, c.payloadSha256, c.payloadTextSha256,
      Buffer.from(c.signature), c.fingerprint, c.issuedAt] as never[],
  );
  return code(rows[0]);
}

export async function supersedeCode(w: DbTransaction, oldId: string, newId: string): Promise<void> {
  await sql(w)`update record.verify_codes set status = 'superseded', superseded_by_id = ${newId}, status_changed_at = now()
               where id = ${oldId} and status = 'valid'`;
}

export async function revokeCode(w: DbTransaction, id: string, reason: 'owner_withdrew' | 'account_deleted' | 'issued_in_error'): Promise<boolean> {
  const rows = await sql(w)`update record.verify_codes set status = 'revoked', revoked_reason = ${reason}, status_changed_at = now()
                             where id = ${id} and status = 'valid' returning id`;
  return rows.length === 1;
}

/** Account deletion (19 §4.9): entry and snapshot codes revoked; letter codes kept as "valid at issue" (R-132). */
export async function eraseCodesOnDeletion(w: DbTransaction, practitionerId: string): Promise<{ revoked: number; letters: number }> {
  const s = sql(w);
  const revoked = await s`update record.verify_codes set status = 'revoked', revoked_reason = 'account_deleted', status_changed_at = now()
                           where practitioner_id = ${practitionerId} and status = 'valid' and target_type <> 'reference_letter' returning id`;
  const letters = await s`update record.verify_codes set valid_at_issue_only = true, status_changed_at = coalesce(status_changed_at, now())
                           where practitioner_id = ${practitionerId} and target_type = 'reference_letter' and status = 'valid'
                             and not valid_at_issue_only returning id`;
  return { revoked: revoked.length, letters: letters.length };
}

export async function listValidCodesSignedWith(tx: DbTransaction, keyRef: string, limit: number): Promise<CodeRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${CODE_COLUMNS} from record.verify_codes c
      where c.status = 'valid' and c.signing_key_ref = $1
        and not exists (select 1 from record.verify_code_signatures s where s.verify_code_id = c.id and s.replaced_key_ref = $1)
      order by c.issued_at limit $2`,
    [keyRef, limit],
  );
  return rows.map(code);
}

export async function insertResignature(
  w: DbTransaction,
  r: { verifyCodeId: string; signingKeyRef: string; replacedKeyRef: string; signature: Uint8Array; fingerprint: string },
): Promise<void> {
  await sql(w)`insert into record.verify_code_signatures (verify_code_id, signing_key_ref, replaced_key_ref, signature, fingerprint, reason, recorded_by)
               values (${r.verifyCodeId}, ${r.signingKeyRef}, ${r.replacedKeyRef}, ${Buffer.from(r.signature)}, ${r.fingerprint}, 'key_compromised', app.uid())
               on conflict (verify_code_id, signing_key_ref) do nothing`;
}

export async function sampleValidCodes(tx: DbTransaction, size: number): Promise<CodeRow[]> {
  const rows = await sql(tx).unsafe(`select ${CODE_COLUMNS} from record.verify_codes where status = 'valid' and not valid_at_issue_only order by random() limit $1`, [size]);
  return rows.map(code);
}

export interface SigningKeyRow {
  key_ref: string;
  purpose: 'record' | 'artifact';
  public_key: string;
  fingerprint_sha256: string;
  status: 'active' | 'retired' | 'compromised';
  activated_at: string | null;
  retired_at: string | null;
  compromised_at: string | null;
}

/** `/r/keys.json` (19 §5.2 GetSigningKeys): every record-purpose key, any status (35 R-079). */
export async function listSigningKeys(tx: DbTransaction, purpose: 'record' | 'artifact'): Promise<SigningKeyRow[]> {
  const rows = await sql(tx)<SigningKeyRow[]>`select key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at, compromised_at
                                              from platform.signing_keys where purpose = ${purpose} order by activated_at nulls last, key_ref`;
  return rows.map((r) => ({ ...r, activated_at: iso(r.activated_at), retired_at: iso(r.retired_at), compromised_at: iso(r.compromised_at) }));
}

export async function findSigningKey(tx: DbTransaction, keyRef: string): Promise<SigningKeyRow | null> {
  const rows = await sql(tx)<SigningKeyRow[]>`select key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at, compromised_at
                                              from platform.signing_keys where key_ref = ${keyRef}`;
  return rows[0] ?? null;
}

export interface VerifyLookupRow {
  state: 'valid' | 'superseded' | 'revoked' | 'unavailable' | 'not_found';
  code: string | null;
  target_type: string | null;
  issued_at: string | null;
  status_changed_at: string | null;
  fingerprint: string | null;
  signing_key_ref: string | null;
  payload: Record<string, unknown> | null;
  current_code: string | null;
}

/** record.verify_code(): counts the lookup by day and result (never IP, REC-17). */
export async function verifyLookup(tx: DbTransaction, input: string): Promise<VerifyLookupRow> {
  const rows = await sql(tx)<VerifyLookupRow[]>`select * from record.verify_code(${input})`;
  const r = rows[0]!;
  return { ...r, issued_at: iso(r.issued_at), status_changed_at: iso(r.status_changed_at) };
}

export interface VerifySignatureRow {
  code: string;
  state: string;
  signing_key_ref: string;
  signature: string;
  payload_text: string;
  payload_sha256: string;
  original_key_ref: string;
  resigned_at: string | null;
}

export async function verifySignature(tx: DbTransaction, input: string): Promise<VerifySignatureRow | null> {
  const rows = await sql(tx)<VerifySignatureRow[]>`select * from record.verify_code_signature(${input})`;
  const r = rows[0];
  return r ? { ...r, resigned_at: iso(r.resigned_at) } : null;
}

export async function lookupCountsForPractitioner(tx: DbTransaction, practitionerId: string): Promise<{ result: string; lookups: number }[]> {
  return sql(tx)<{ result: string; lookups: number }[]>`
    select l.result, sum(l.lookup_count)::int as lookups from record.verify_lookup_counts l
      join record.verify_codes c on c.id = l.verify_code_id where c.practitioner_id = ${practitionerId} group by l.result`;
}
