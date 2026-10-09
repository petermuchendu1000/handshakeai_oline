/** SQL for credentials and the append-only verification ledger (11 §2.2; C16, C4, PRF-1, PRF-2, PRF-5). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { AttemptKind, AttentionCode, CredentialStatus, EvidenceGrade, VerificationMethod, VerificationResult } from '../domain/credentials';

export interface CredentialRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly credentialTypeId: string;
  readonly fieldId: string | null;
  readonly jurisdictionCode: string | null;
  readonly issuerName: string;
  readonly numberLast4: string | null;
  readonly numberHmac: string | null;
  readonly nameOnCredential: string | null;
  readonly issuedOn: string | null;
  readonly expiresOn: string | null;
  readonly status: CredentialStatus;
  readonly attentionCode: AttentionCode | null;
  readonly attentionDetail: string | null;
  readonly practitionerNote: string | null;
  readonly currentVerificationId: string | null;
  readonly verifiedAt: Date | null;
  readonly nextRecheckOn: string | null;
  readonly slaClockId: string | null;
  readonly pendingReferralBy: string | null;
  readonly pendingReferralAt: Date | null;
  readonly pendingReferralEvidenceItemId: string | null;
  readonly documentFileId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly lockVersion: number;
}

/** Columns every caller may read (the owner never reads the ciphertext or the HMAC, 11 §6.2). */
const VISIBLE = `id, practitioner_id, credential_type_id, field_id, jurisdiction_code, issuer_name, number_last4, name_on_credential,
  to_char(issued_on, 'YYYY-MM-DD') as issued_on, to_char(expires_on, 'YYYY-MM-DD') as expires_on, status, attention_code, attention_detail,
  practitioner_note, current_verification_id, verified_at, to_char(next_recheck_on, 'YYYY-MM-DD') as next_recheck_on, sla_clock_id,
  pending_referral_by, pending_referral_at, pending_referral_evidence_item_id, document_file_id, created_at, updated_at, lock_version`;

const credRow = (r: Record<string, unknown>): CredentialRow => ({
  id: r['id'] as string,
  practitionerId: r['practitioner_id'] as string,
  credentialTypeId: r['credential_type_id'] as string,
  fieldId: r['field_id'] as string | null,
  jurisdictionCode: r['jurisdiction_code'] as string | null,
  issuerName: r['issuer_name'] as string,
  numberLast4: r['number_last4'] as string | null,
  numberHmac: (r['number_hmac'] as string | null | undefined) ?? null,
  nameOnCredential: r['name_on_credential'] as string | null,
  issuedOn: r['issued_on'] as string | null,
  expiresOn: r['expires_on'] as string | null,
  status: r['status'] as CredentialStatus,
  attentionCode: r['attention_code'] as AttentionCode | null,
  attentionDetail: r['attention_detail'] as string | null,
  practitionerNote: r['practitioner_note'] as string | null,
  currentVerificationId: r['current_verification_id'] as string | null,
  verifiedAt: r['verified_at'] as Date | null,
  nextRecheckOn: r['next_recheck_on'] as string | null,
  slaClockId: r['sla_clock_id'] as string | null,
  pendingReferralBy: r['pending_referral_by'] as string | null,
  pendingReferralAt: r['pending_referral_at'] as Date | null,
  pendingReferralEvidenceItemId: r['pending_referral_evidence_item_id'] as string | null,
  documentFileId: r['document_file_id'] as string | null,
  createdAt: r['created_at'] as Date,
  updatedAt: r['updated_at'] as Date,
  lockVersion: r['lock_version'] as number,
});

export async function findCredential(tx: DbTransaction, id: string): Promise<CredentialRow | null> {
  const rows = await sqlOf(tx).unsafe(`select ${VISIBLE} from profile.credentials where id = $1`, [id]);
  return rows[0] ? credRow(rows[0]) : null;
}

/** Writer or system read including the HMAC (duplicate detection). */
export async function findCredentialFull(tx: DbTransaction, id: string): Promise<CredentialRow | null> {
  const rows = await sqlOf(tx).unsafe(`select ${VISIBLE}, number_hmac from profile.credentials where id = $1`, [id]);
  return rows[0] ? credRow(rows[0]) : null;
}

export async function listCredentials(tx: DbTransaction, practitionerId: string): Promise<CredentialRow[]> {
  const rows = await sqlOf(tx).unsafe(`select ${VISIBLE} from profile.credentials where practitioner_id = $1 order by created_at`, [practitionerId]);
  return rows.map(credRow);
}

export async function sameNumberHolders(w: DbTransaction, numberHmac: string): Promise<{ id: string; practitionerId: string }[]> {
  const rows = await sqlOf(w)<{ id: string; practitioner_id: string }[]>`select id, practitioner_id from profile.credentials where number_hmac = ${numberHmac} and status <> 'withdrawn'`;
  return rows.map((r) => ({ id: r.id, practitionerId: r.practitioner_id }));
}

export async function insertCredential(
  w: DbTransaction,
  c: { id: string; practitionerId: string; credentialTypeId: string; fieldId: string | null; jurisdictionCode: string | null; issuerName: string; numberCiphertext: Uint8Array | null; numberLast4: string | null; numberHmac: string | null; nameOnCredential: string | null; issuedOn: string | null; expiresOn: string | null; documentFileId: string | null },
): Promise<void> {
  await sqlOf(w)`insert into profile.credentials (id, practitioner_id, credential_type_id, field_id, jurisdiction_code, issuer_name, number_ciphertext,
      number_last4, number_hmac, name_on_credential, issued_on, expires_on, document_file_id)
    values (${c.id}, ${c.practitionerId}, ${c.credentialTypeId}, ${c.fieldId}, ${c.jurisdictionCode}, ${c.issuerName},
      ${c.numberCiphertext === null ? null : Buffer.from(c.numberCiphertext)}, ${c.numberLast4}, ${c.numberHmac}, ${c.nameOnCredential},
      ${c.issuedOn}, ${c.expiresOn}, ${c.documentFileId})`;
}

export async function updateCredentialClaim(
  w: DbTransaction,
  id: string,
  c: { issuerName?: string; jurisdictionCode?: string | null; numberCiphertext?: Uint8Array | null; numberLast4?: string | null; numberHmac?: string | null; nameOnCredential?: string | null; issuedOn?: string | null; expiresOn?: string | null; documentFileId?: string | null; fieldId?: string | null },
): Promise<void> {
  const sql = sqlOf(w);
  if (c.issuerName !== undefined) await sql`update profile.credentials set issuer_name = ${c.issuerName} where id = ${id}`;
  if (c.jurisdictionCode !== undefined) await sql`update profile.credentials set jurisdiction_code = ${c.jurisdictionCode} where id = ${id}`;
  if (c.numberHmac !== undefined) {
    await sql`update profile.credentials set number_ciphertext = ${c.numberCiphertext ? Buffer.from(c.numberCiphertext) : null}, number_last4 = ${c.numberLast4 ?? null}, number_hmac = ${c.numberHmac} where id = ${id}`;
  }
  if (c.nameOnCredential !== undefined) await sql`update profile.credentials set name_on_credential = ${c.nameOnCredential} where id = ${id}`;
  if (c.issuedOn !== undefined) await sql`update profile.credentials set issued_on = ${c.issuedOn} where id = ${id}`;
  if (c.expiresOn !== undefined) await sql`update profile.credentials set expires_on = ${c.expiresOn} where id = ${id}`;
  if (c.documentFileId !== undefined) await sql`update profile.credentials set document_file_id = ${c.documentFileId} where id = ${id}`;
  if (c.fieldId !== undefined) await sql`update profile.credentials set field_id = ${c.fieldId} where id = ${id}`;
}

export async function setCredentialState(
  w: DbTransaction,
  id: string,
  s: { status: CredentialStatus; attentionCode?: AttentionCode | null; attentionDetail?: string | null; practitionerNote?: string | null; currentVerificationId?: string | null; verified?: boolean; nextRecheckOn?: string | null; slaClockId?: string | null; expectedLockVersion?: number },
): Promise<boolean> {
  const sql = sqlOf(w);
  const rows = await sql`update profile.credentials set status = ${s.status},
      attention_code = ${s.attentionCode ?? null}, attention_detail = ${s.attentionDetail ?? null},
      practitioner_note = case when ${s.practitionerNote !== undefined} then ${s.practitionerNote ?? null} else practitioner_note end,
      current_verification_id = coalesce(${s.currentVerificationId ?? null}::uuid, current_verification_id),
      verified_at = case when ${s.verified ?? false} then now() else verified_at end,
      next_recheck_on = case when ${s.nextRecheckOn !== undefined} then ${s.nextRecheckOn ?? null}::date else next_recheck_on end,
      sla_clock_id = case when ${s.slaClockId !== undefined} then ${s.slaClockId ?? null}::uuid else sla_clock_id end
    where id = ${id} and (${s.expectedLockVersion ?? null}::int is null or lock_version = ${s.expectedLockVersion ?? null}) returning id`;
  return rows.length > 0;
}

export async function setPendingReferral(w: DbTransaction, id: string, by: string | null, evidenceItemId: string | null): Promise<void> {
  await sqlOf(w)`update profile.credentials set pending_referral_by = ${by}, pending_referral_at = case when ${by}::uuid is null then null else now() end,
      pending_referral_evidence_item_id = ${evidenceItemId} where id = ${id}`;
}

export interface VerificationRow {
  readonly id: string;
  readonly credentialId: string;
  readonly attemptKind: AttemptKind;
  readonly method: VerificationMethod;
  readonly result: VerificationResult;
  readonly evidenceGrade: EvidenceGrade | null;
  readonly registryId: string | null;
  readonly registryCheckedAt: Date | null;
  readonly matchSummary: Record<string, unknown> | null;
  readonly evidenceItemId: string | null;
  readonly decisionRecordId: string | null;
  readonly decidedByKind: 'system' | 'staff';
  readonly decidedBy: string | null;
  readonly recordedAt: Date;
}

export async function listVerifications(tx: DbTransaction, credentialIds: readonly string[]): Promise<VerificationRow[]> {
  const rows = await sqlOf(tx)`select * from profile.credential_verifications where credential_id = any(${credentialIds as string[]}::uuid[]) order by recorded_at`;
  return rows.map((r) => ({
    id: r['id'] as string,
    credentialId: r['credential_id'] as string,
    attemptKind: r['attempt_kind'] as AttemptKind,
    method: r['method'] as VerificationMethod,
    result: r['result'] as VerificationResult,
    evidenceGrade: r['evidence_grade'] as EvidenceGrade | null,
    registryId: r['registry_id'] as string | null,
    registryCheckedAt: r['registry_checked_at'] as Date | null,
    matchSummary: r['match_summary'] as Record<string, unknown> | null,
    evidenceItemId: r['evidence_item_id'] as string | null,
    decisionRecordId: r['decision_record_id'] as string | null,
    decidedByKind: r['decided_by_kind'] as 'system' | 'staff',
    decidedBy: r['decided_by'] as string | null,
    recordedAt: r['recorded_at'] as Date,
  }));
}

export async function insertVerification(
  w: DbTransaction,
  v: { credentialId: string; attemptKind: AttemptKind; method: VerificationMethod; result: VerificationResult; evidenceGrade: EvidenceGrade | null; registryId: string | null; registryCheckedAt: string | null; matchSummary: Record<string, unknown> | null; evidenceItemId: string | null; decisionRecordId: string | null; decidedByKind: 'system' | 'staff'; decidedBy: string | null; secondApproverId: string | null; recordedBy: string | null },
): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`insert into profile.credential_verifications (credential_id, attempt_kind, method, result, evidence_grade, registry_id,
      registry_checked_at, match_summary, match_summary_schema_version, evidence_item_id, decision_record_id, decided_by_kind, decided_by, second_approver_id, recorded_by)
    values (${v.credentialId}, ${v.attemptKind}, ${v.method}, ${v.result}, ${v.evidenceGrade}, ${v.registryId}, ${v.registryCheckedAt},
      ${v.matchSummary === null ? null : sql.json(v.matchSummary as never)}, ${v.matchSummary === null ? null : 1}, ${v.evidenceItemId},
      ${v.decisionRecordId}, ${v.decidedByKind}, ${v.decidedBy}, ${v.secondApproverId}, ${v.recordedBy}) returning id`;
  return (rows[0] as { id: string }).id;
}

/** The latest verification row of a credential (the pending row a lookup works on). */
export async function latestVerification(tx: DbTransaction, credentialId: string): Promise<VerificationRow | null> {
  const all = await listVerifications(tx, [credentialId]);
  return all.at(-1) ?? null;
}

export async function countRegistryUnavailableSince(tx: DbTransaction, credentialId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from profile.credential_verifications v
    where v.credential_id = ${credentialId} and v.result = 'registry_unavailable'
      and v.recorded_at > coalesce((select max(p.recorded_at) from profile.credential_verifications p where p.credential_id = ${credentialId} and p.result = 'pending'), '-infinity')`;
  return rows[0]?.n ?? 0;
}

// ---- Queues and jobs --------------------------------------------------------------------------------------------

export interface QueueRow {
  readonly credentialId: string;
  readonly credentialTypeId: string;
  readonly typeLabel: string;
  readonly category: string;
  readonly issuerName: string;
  readonly jurisdictionCode: string | null;
  readonly fieldId: string | null;
  readonly status: CredentialStatus;
  readonly method: VerificationMethod | null;
  readonly submittedAt: Date;
  readonly slaDueAt: Date | null;
  readonly pendingReferral: boolean;
  readonly registryUnavailable: boolean;
}

/** A-04 queue (RLS: staff `credentials:read` field-scoped). */
export async function credentialQueue(tx: DbTransaction, filter: { status: readonly CredentialStatus[]; method: string | null; limit: number }): Promise<QueueRow[]> {
  const rows = await sqlOf(tx)`
    select c.id, c.credential_type_id, t.label as type_label, t.category, c.issuer_name, c.jurisdiction_code, c.field_id, c.status, c.created_at,
           c.pending_referral_by is not null as pending_referral, v.method, v.result, k.due_at
      from profile.credentials c
      join profile.credential_types t on t.id = c.credential_type_id
      left join lateral (select method, result from profile.credential_verifications x where x.credential_id = c.id order by x.recorded_at desc limit 1) v on true
      left join platform.sla_clocks k on k.id = c.sla_clock_id
     where c.status = any(${filter.status as string[]}) and (${filter.method}::text is null or v.method = ${filter.method})
     order by k.due_at nulls last, c.created_at limit ${filter.limit}`;
  return rows.map((r) => ({
    credentialId: r['id'] as string,
    credentialTypeId: r['credential_type_id'] as string,
    typeLabel: r['type_label'] as string,
    category: r['category'] as string,
    issuerName: r['issuer_name'] as string,
    jurisdictionCode: r['jurisdiction_code'] as string | null,
    fieldId: r['field_id'] as string | null,
    status: r['status'] as CredentialStatus,
    method: r['method'] as VerificationMethod | null,
    submittedAt: r['created_at'] as Date,
    slaDueAt: r['due_at'] as Date | null,
    pendingReferral: r['pending_referral'] as boolean,
    registryUnavailable: r['result'] === 'registry_unavailable',
  }));
}

export async function expiringCredentials(tx: DbTransaction, today: string, limit: number): Promise<{ id: string; expiresOn: string; practitionerId: string; method: VerificationMethod | null }[]> {
  const rows = await sqlOf(tx)`select c.id, to_char(c.expires_on, 'YYYY-MM-DD') as expires_on, c.practitioner_id, v.method
      from profile.credentials c left join profile.credential_verifications v on v.id = c.current_verification_id
     where c.status = 'verified' and c.expires_on < ${today}::date order by c.expires_on limit ${limit}`;
  return rows.map((r) => ({ id: r['id'] as string, expiresOn: r['expires_on'] as string, practitionerId: r['practitioner_id'] as string, method: r['method'] as VerificationMethod | null }));
}

export async function recheckDue(tx: DbTransaction, today: string, limit: number): Promise<{ id: string; practitionerId: string; registryId: string | null; method: VerificationMethod | null }[]> {
  const rows = await sqlOf(tx)`select c.id, c.practitioner_id, v.registry_id, v.method
      from profile.credentials c left join profile.credential_verifications v on v.id = c.current_verification_id
     where c.status = 'verified' and c.next_recheck_on <= ${today}::date
       and not exists (select 1 from profile.credential_verifications p where p.credential_id = c.id and p.attempt_kind = 'scheduled_recheck'
                         and p.result = 'pending' and p.recorded_at > c.verified_at)
     order by c.next_recheck_on limit ${limit}`;
  return rows.map((r) => ({ id: r['id'] as string, practitionerId: r['practitioner_id'] as string, registryId: r['registry_id'] as string | null, method: r['method'] as VerificationMethod | null }));
}

/** Credentials whose latest row is a `pending` registry_api lookup (the lookup job's work list). */
export async function pendingApiLookups(tx: DbTransaction, limit: number): Promise<{ credentialId: string; verificationId: string; registryId: string | null; attemptKind: AttemptKind }[]> {
  const rows = await sqlOf(tx)`select c.id as credential_id, v.id as verification_id, v.registry_id, v.attempt_kind
      from profile.credentials c
      join lateral (select * from profile.credential_verifications x where x.credential_id = c.id order by x.recorded_at desc limit 1) v on true
     where c.status in ('checking','verified') and v.method = 'registry_api' and v.result in ('pending','registry_unavailable')
     order by v.recorded_at limit ${limit}`;
  return rows.map((r) => ({ credentialId: r['credential_id'] as string, verificationId: r['verification_id'] as string, registryId: r['registry_id'] as string | null, attemptKind: r['attempt_kind'] as AttemptKind }));
}

export async function fieldIdsWithVerifiedPrimary(tx: DbTransaction, practitionerId: string): Promise<{ credentialTypeId: string; status: string; evidenceGrade: string | null; countsForCredVer: boolean }[]> {
  const rows = await sqlOf(tx)`select c.credential_type_id, c.status, v.evidence_grade, t.counts_for_cred_ver
      from profile.credentials c join profile.credential_types t on t.id = c.credential_type_id
      left join profile.credential_verifications v on v.id = c.current_verification_id
     where c.practitioner_id = ${practitionerId}`;
  return rows.map((r) => ({ credentialTypeId: r['credential_type_id'] as string, status: r['status'] as string, evidenceGrade: r['evidence_grade'] as string | null, countsForCredVer: r['counts_for_cred_ver'] as boolean }));
}

export async function eraseCredentialPii(w: DbTransaction, practitionerId: string): Promise<{ count: number; documentFileIds: string[] }> {
  const rows = await sqlOf(w)<{ id: string; document_file_id: string | null }[]>`update profile.credentials set number_ciphertext = null, number_hmac = null,
      number_last4 = null, name_on_credential = null, attention_detail = null, practitioner_note = null
    where practitioner_id = ${practitionerId} returning id, document_file_id`;
  return { count: rows.length, documentFileIds: rows.map((r) => r.document_file_id).filter((x): x is string => x !== null) };
}
