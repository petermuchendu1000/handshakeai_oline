/** SQL for consents and media assets (23 §2.2, §3.4, §4.6). */
import type { DbTransaction } from '@pantheons/kernel';
import type { ConsentType } from '@pantheons/contracts/content';
import { day, int, iso, isoRequired, jsonObject, sql } from './sql';

export interface ConsentRow {
  id: string;
  consentType: ConsentType;
  subjectKind: 'practitioner' | 'lab_org' | 'external_person';
  practitionerId: string | null;
  labOrgId: string | null;
  scope: Record<string, unknown>;
  grantedVia: 'in_app' | 'signed_form' | 'email_confirmation' | 'lab_admin_in_portal';
  evidenceFileId: string | null;
  grantedAt: string;
  expiresOn: string | null;
  isPaidContribution: boolean;
  status: 'active' | 'revoked' | 'expired';
  revokedAt: string | null;
  withdrawalDueAt: string | null;
  withdrawalCompletedAt: string | null;
}

const COLS = [
  'id', 'consent_type', 'subject_kind', 'practitioner_id', 'lab_org_id', 'scope', 'granted_via', 'evidence_file_id',
  'granted_at', 'expires_on', 'is_paid_contribution', 'status', 'revoked_at', 'withdrawal_due_at',
  'withdrawal_completed_at',
].join(', ');

type Raw = { id: string; consent_type: ConsentType; subject_kind: ConsentRow['subjectKind']; practitioner_id: string | null; lab_org_id: string | null; scope: unknown; granted_via: ConsentRow['grantedVia']; evidence_file_id: string | null; granted_at: Date; expires_on: Date | null; is_paid_contribution: boolean; status: ConsentRow['status']; revoked_at: Date | null; withdrawal_due_at: Date | null; withdrawal_completed_at: Date | null };

const toRow = (r: Raw): ConsentRow => ({
  id: r.id, consentType: r.consent_type, subjectKind: r.subject_kind, practitionerId: r.practitioner_id,
  labOrgId: r.lab_org_id, scope: jsonObject(r.scope), grantedVia: r.granted_via, evidenceFileId: r.evidence_file_id,
  grantedAt: isoRequired(r.granted_at), expiresOn: day(r.expires_on), isPaidContribution: r.is_paid_contribution,
  status: r.status, revokedAt: iso(r.revoked_at), withdrawalDueAt: iso(r.withdrawal_due_at),
  withdrawalCompletedAt: iso(r.withdrawal_completed_at),
});

export async function findConsent(tx: DbTransaction, id: string): Promise<ConsentRow | null> {
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.consents where id = ${id}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function findConsentsByIds(tx: DbTransaction, ids: readonly string[]): Promise<ConsentRow[]> {
  if (ids.length === 0) return [];
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.consents where id = any (${[...ids] as string[]}::uuid[])`;
  return rows.map(toRow);
}

/** Visible consents: RLS restricts to the subject (practitioner or lab with `consents:write`) or staff. */
export async function listVisibleConsents(tx: DbTransaction, filter: { labOrgId: string | null; includeInactive: boolean }): Promise<ConsentRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`
    select ${s.unsafe(COLS)} from content.consents
     where (${filter.labOrgId}::uuid is null or lab_org_id = ${filter.labOrgId})
       and (${filter.includeInactive} or status = 'active')
     order by granted_at desc`;
  return rows.map(toRow);
}

export async function listActiveConsentsOfType(tx: DbTransaction, consentType: ConsentType, fieldId: string | null): Promise<ConsentRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`
    select ${s.unsafe(COLS)} from content.consents
     where consent_type = ${consentType} and status = 'active'
       and (expires_on is null or expires_on >= current_date)
       and (${fieldId}::uuid is null or scope -> 'field_ids' ? ${fieldId}::text or (scope ->> 'field_id') = ${fieldId}::text)
     order by granted_at`;
  return rows.map(toRow);
}

export async function insertConsent(w: DbTransaction, c: {
  consentType: ConsentType; subjectKind: ConsentRow['subjectKind']; practitionerId: string | null; labOrgId: string | null;
  externalPersonName: string | null; externalPersonEmail: string | null; scope: Record<string, unknown>;
  consentTextSha256: string; grantedVia: ConsentRow['grantedVia']; evidenceFileId: string | null;
  expiresOn: string | null; isPaidContribution: boolean;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.consents
      (consent_type, subject_kind, practitioner_id, lab_org_id, external_person_name, external_person_email, scope,
       consent_text_sha256, granted_via, evidence_file_id, expires_on, is_paid_contribution, status)
    values (${c.consentType}, ${c.subjectKind}, ${c.practitionerId}, ${c.labOrgId}, ${c.externalPersonName},
            ${c.externalPersonEmail}, ${s.json(c.scope as never)}, ${c.consentTextSha256}, ${c.grantedVia},
            ${c.evidenceFileId}, ${c.expiresOn}, ${c.isPaidContribution}, 'active')
    returning id`;
  return rows[0]?.id as string;
}

/** Same subject, type and scope hash already granted and still active: the command answers idempotently. */
export async function findEquivalentActiveConsent(tx: DbTransaction, c: { consentType: ConsentType; practitionerId: string | null; labOrgId: string | null; consentTextSha256: string }): Promise<ConsentRow | null> {
  const s = sql(tx);
  const rows = await s<Raw[]>`
    select ${s.unsafe(COLS)} from content.consents
     where consent_type = ${c.consentType} and status = 'active'
       and practitioner_id is not distinct from ${c.practitionerId}
       and lab_org_id is not distinct from ${c.labOrgId}
       and consent_text_sha256 = ${c.consentTextSha256}
     limit 1`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function revokeConsent(w: DbTransaction, id: string, input: { reason: string | null; withdrawalDueAt: string; status: 'revoked' | 'expired' }): Promise<boolean> {
  const s = sql(w);
  const rows = input.status === 'revoked'
    ? await s<{ id: string }[]>`
        update content.consents
           set status = 'revoked', revoked_at = now(), revoke_reason = ${input.reason}, withdrawal_due_at = ${input.withdrawalDueAt}
         where id = ${id} and status = 'active'
        returning id`
    : await s<{ id: string }[]>`
        update content.consents
           set status = 'expired', withdrawal_due_at = ${input.withdrawalDueAt}
         where id = ${id} and status = 'active'
        returning id`;
  return rows.length === 1;
}

export async function completeWithdrawal(w: DbTransaction, id: string): Promise<void> {
  const s = sql(w);
  await s`update content.consents set withdrawal_completed_at = now() where id = ${id} and withdrawal_completed_at is null`;
}

/** Consents due to expire, for the daily job (§7 `content.expire_consents`). */
export async function listConsentsDueToExpire(tx: DbTransaction, today: string, limit: number): Promise<ConsentRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`
    select ${s.unsafe(COLS)} from content.consents
     where status = 'active' and expires_on is not null and expires_on < ${today}
     order by expires_on
     limit ${limit}`;
  return rows.map(toRow);
}

/** Revoked consents past their withdrawal window without completion (§7 `content.withdrawal_watch`). */
export async function listOverdueWithdrawals(tx: DbTransaction, nowIso: string, limit: number): Promise<ConsentRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`
    select ${s.unsafe(COLS)} from content.consents
     where status = 'revoked' and withdrawal_completed_at is null and withdrawal_due_at < ${nowIso}
     order by withdrawal_due_at
     limit ${limit}`;
  return rows.map(toRow);
}

export async function countOverdueWithdrawals(tx: DbTransaction, nowIso: string): Promise<number> {
  const s = sql(tx);
  const rows = await s<{ n: string }[]>`
    select count(*)::text as n from content.consents
     where status = 'revoked' and withdrawal_completed_at is null and withdrawal_due_at < ${nowIso}`;
  return int(rows[0]?.n ?? '0');
}

export async function listPractitionerConsents(tx: DbTransaction, practitionerId: string): Promise<ConsentRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.consents where practitioner_id = ${practitionerId} order by granted_at`;
  return rows.map(toRow);
}

// --- Media assets -----------------------------------------------------------------------------------------------

export async function withdrawMediaAssetsOfConsent(w: DbTransaction, consentId: string): Promise<string[]> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.media_assets set status = 'withdrawn' where consent_id = ${consentId} and status = 'active' returning id`;
  return rows.map((r) => r.id);
}

export async function insertMediaAsset(w: DbTransaction, m: {
  kind: 'portrait' | 'video' | 'audio' | 'image' | 'logo' | 'figure' | 'document';
  fileId: string; altText: string; caption: string | null; transcriptFileId: string | null; captionsFileId: string | null;
  consentId: string | null; rights: 'owned' | 'licensed' | 'consented'; licenceExpiresOn: string | null;
}): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.media_assets (kind, file_id, alt_text, caption, transcript_file_id, captions_file_id, consent_id, rights, licence_expires_on, status)
    values (${m.kind}, ${m.fileId}, ${m.altText}, ${m.caption}, ${m.transcriptFileId}, ${m.captionsFileId}, ${m.consentId}, ${m.rights}, ${m.licenceExpiresOn}, 'active')
    returning id`;
  return rows[0]?.id as string;
}

export async function withdrawMediaAsset(w: DbTransaction, id: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`update content.media_assets set status = 'withdrawn' where id = ${id} and status = 'active' returning id`;
  return rows.length === 1;
}
